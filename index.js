const dns = require('node:dns');
const { setGlobalDispatcher, Agent } = require('undici');
const http = require('http');
const https = require('https');

dns.setDefaultResultOrder('ipv4first');

const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Bot aktif ve calisiyor!\n');
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`🌐 Web sunucusu ${PORT} portunda calisiyor.`);
});

const RENDER_URL = process.env.RENDER_EXTERNAL_URL || 'https://aynen-inandik-bot.onrender.com';
setInterval(() => {
    https.get(RENDER_URL, (res) => {
        console.log(`[Ping] Bot uyanik tutuluyor. Durum kodu: ${res.statusCode}`);
    }).on('error', (err) => {
        console.error('[Ping Hatasi]:', err.message);
    });
}, 10 * 60 * 1000);

const customAgent = new Agent({
    connectTimeout: 60000,
    headersTimeout: 60000,
    bodyTimeout: 60000
});

setGlobalDispatcher(customAgent);

const { 
    Client, 
    GatewayIntentBits, 
    EmbedBuilder, 
    ActionRowBuilder, 
    ButtonBuilder, 
    ButtonStyle, 
    ModalBuilder, 
    TextInputBuilder, 
    TextInputStyle, 
    ChannelType, 
    PermissionsBitField, 
    MessageFlags 
} = require('discord.js');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildVoiceStates
    ],
    rest: {
        timeout: 60000,
        agent: customAgent
    }
});

process.on('unhandledRejection', error => {
    console.error('⚠️ Ağ gecikmesi yakalandı:', error.message);
});

process.on('uncaughtException', error => {
    console.error('⚠️ Kritik hata önlendi:', error.message);
});

const lobbies = new Map();

client.once('ready', () => {
    console.log(`✅ ${client.user.tag} olarak bot başarıyla giriş yaptı ve hazır!`);
});

client.on('messageCreate', async message => {
    if (message.author.bot) return;

    if (message.content === '!oyunkur') {
        const lobbyId = `${message.guild.id}_${Date.now()}`;

        lobbies.set(lobbyId, {
            id: lobbyId,
            guild: message.guild,
            hostId: message.author.id,
            players: new Set([message.author.id]),
            password: null,
            started: false,
            settings: {
                discussionTime: 60,
                nightTime: 30
            },
            roles: {},
            alive: new Set(),
            dead: new Set(),
            categoryId: null,
            channels: [],
            notes: {},
            phase: 'lobby',
            timerMessageId: null
        });

        await sendLobbyMessage(message.channel, lobbyId);
    }
});

async function sendLobbyMessage(channel, lobbyId) {
    const lobi = lobbies.get(lobbyId);
    if (!lobi) return;

    const playerList = Array.from(lobbies.get(lobbyId).players).map(id => `<@${id}>`).join('\n') || '*Henüz kimse katılmadı.*';
    const pwdStatus = lobi.password ? `🔒 Şifreli Lobi` : `🔓 Açık Lobi (Şifresiz)`;

    const embed = new EmbedBuilder()
        .setTitle('🎭 Aynen İnandık! - Özel Oyun Lobisi')
        .setDescription(`Yeni bir lobi kuruldu! Arkadaşlarınla katılabilir, şifre koyabilir veya süreleri ayarlayabilirsin.\n\n**Durum:** ${pwdStatus}\n⏱️ **Tartışma Süresi:** ${lobi.settings.discussionTime} sn | **Gece Süresi:** ${lobi.settings.nightTime} sn\n**Mevcut Oyuncular (${lobi.players.size}):**\n${playerList}`)
        .setColor(0x2f3136);

    const row1 = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder().setCustomId(`katil_${lobbyId}`).setLabel('🎮 Oyuna Katıl').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`sifre_${lobbyId}`).setLabel('🔑 Şifre Koy').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`sureler_${lobbyId}`).setLabel('⏱️ Süreleri Ayarla').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`ayril_${lobbyId}`).setLabel('🚪 Ayrıl').setStyle(ButtonStyle.Danger)
        );

    const row2 = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder().setCustomId(`baslat_${lobbyId}`).setLabel('🚀 Oyunu Başlat (Min 6)').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(`dagit_${lobbyId}`).setLabel('🛑 Lobiyi Dağıt').setStyle(ButtonStyle.Danger)
        );

    await channel.send({ embeds: [embed], components: [row1, row2] });
}

client.on('interactionCreate', async interaction => {
    try {
        if (interaction.isButton()) {
            const firstUnderscore = interaction.customId.indexOf('_');
            const action = interaction.customId.substring(0, firstUnderscore);
            const lobbyId = interaction.customId.substring(firstUnderscore + 1);
            
            const lobi = lobbies.get(lobbyId);

            if (!lobi && action !== 'katil') {
                return await interaction.reply({ content: '⚠️ Bu lobi artık mevcut değil veya kapatılmış.', flags: MessageFlags.Ephemeral });
            }

            const userId = interaction.user.id;

            if (action === 'katil') {
                if (!lobi) {
                    return await interaction.reply({ content: '⚠️ Bu lobi kapanmış veya süresi dolmuş.', flags: MessageFlags.Ephemeral });
                }
                if (lobi.password) {
                    const modal = new ModalBuilder()
                        .setCustomId(`sifregirmodal_${lobbyId}`)
                        .setTitle('Lobi Şifresini Girin');

                    const pwdInput = new TextInputBuilder()
                        .setCustomId('girilen_sifre')
                        .setLabel('Lobi Şifresi')
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true);

                    modal.addComponents(new ActionRowBuilder().addComponents(pwdInput));
                    return await interaction.showModal(modal);
                }

                if (lobi.players.has(userId)) {
                    return await interaction.reply({ content: 'Zaten bu lobiye katıldın!', flags: MessageFlags.Ephemeral });
                }
                lobi.players.add(userId);
                await updateLobbyMessage(interaction, lobbyId);
            } 
            else if (action === 'sifre') {
                if (userId !== lobi.hostId) {
                    return await interaction.reply({ content: '⚠️ Sadece lobi kurucusu şifre koyabilir!', flags: MessageFlags.Ephemeral });
                }
                const modal = new ModalBuilder()
                    .setCustomId(`sifrekoymodal_${lobbyId}`)
                    .setTitle('Lobi Şifresi Belirle');

                const pwdInput = new TextInputBuilder()
                    .setCustomId('yeni_sifre')
                    .setLabel('Şifre (Boş bırakırsanız kalkar)')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false);

                modal.addComponents(new ActionRowBuilder().addComponents(pwdInput));
                return await interaction.showModal(modal);
            }
            else if (action === 'sureler') {
                if (userId !== lobi.hostId) {
                    return await interaction.reply({ content: '⚠️ Sadece lobi kurucusu süreleri ayarlayabilir!', flags: MessageFlags.Ephemeral });
                }
                const modal = new ModalBuilder()
                    .setCustomId(`surelermodal_${lobbyId}`)
                    .setTitle('Oyun Sürelerini Ayarla (Saniye)');

                const discInput = new TextInputBuilder()
                    .setCustomId('tartisma_suresi')
                    .setLabel('Gündüz Tartışma Süresi (Saniye)')
                    .setStyle(TextInputStyle.Short)
                    .setValue(String(lobi.settings.discussionTime))
                    .setRequired(true);

                const nightInput = new TextInputBuilder()
                    .setCustomId('gece_suresi')
                    .setLabel('Gece Süresi (Saniye)')
                    .setStyle(TextInputStyle.Short)
                    .setValue(String(lobi.settings.nightTime))
                    .setRequired(true);

                modal.addComponents(
                    new ActionRowBuilder().addComponents(discInput),
                    new ActionRowBuilder().addComponents(nightInput)
                );
                return await interaction.showModal(modal);
            }
            else if (action === 'ayril') {
                if (!lobi.players.has(userId)) {
                    return await interaction.reply({ content: 'Zaten bu lobide değilsin!', flags: MessageFlags.Ephemeral });
                }
                lobi.players.delete(userId);
                if (lobi.players.size === 0) {
                    await cleanupGame(lobi);
                    return await interaction.update({ content: '🚪 Lobide kimse kalmadığı için lobi iptal edildi.', embeds: [], components: [] });
                }
                await updateLobbyMessage(interaction, lobbyId);
            }
            else if (action === 'baslat') {
                if (userId !== lobi.hostId) {
                    return await interaction.reply({ content: '⚠️ Sadece lobi kurucusu oyunu başlatabilir!', flags: MessageFlags.Ephemeral });
                }
                if (lobi.players.size < 6) {
                    return await interaction.reply({ content: '⚠️ Başlatmak için en az 6 oyuncu gerekiyor! (Test için lobi kodundaki sınırı düşürebilirsin)', flags: MessageFlags.Ephemeral });
                }

                lobi.started = true;
                await interaction.update({ content: '🚀 **Oyun odaları gizleniyor ve roller dağıtılıyor...**', embeds: [], components: [] });
                await setupGameChannelsAndStart(lobi);
            }
            else if (action === 'dagit') {
                if (userId !== lobi.hostId && !interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
                    return await interaction.reply({ content: '⚠️ Sadece lobi kurucusu veya yöneticiler kapatabilir!', flags: MessageFlags.Ephemeral });
                }
                await cleanupGame(lobi);
                if (interaction.isUpdatable?.()) {
                    await interaction.update({ content: '🏁 Lobi ve tüm grup odaları tamamen temizlendi!', embeds: [], components: [] }).catch(() => {});
                } else {
                    await interaction.reply({ content: '🏁 Lobi ve tüm grup odaları tamamen temizlendi!', flags: MessageFlags.Ephemeral }).catch(() => {});
                }
            }
            else if (action === 'yetenek') {
                // Oyuncu gece yeteneği butonuna bastığında hedef seçme modalı açılır
                const role = lobi.roles[userId] || 'Masum';
                
                const modal = new ModalBuilder()
                    .setCustomId(`yetenekmodal_${lobbyId}`)
                    .setTitle(`Rolün: ${role}`);

                const targetInput = new TextInputBuilder()
                    .setCustomId('hedef_kisi')
                    .setLabel('Hedef Almak İstediğin Kişi (Adı/Etiketi)')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true);

                modal.addComponents(new ActionRowBuilder().addComponents(targetInput));
                return await interaction.showModal(modal);
            }
        }

        if (interaction.isModalSubmit()) {
            const firstUnderscore = interaction.customId.indexOf('_');
            const modalType = interaction.customId.substring(0, firstUnderscore);
            const lobbyId = interaction.customId.substring(firstUnderscore + 1);
            
            const lobi = lobbies.get(lobbyId);

            if (!lobi) {
                return await interaction.reply({ content: '⚠️ Bu lobi artık aktif değil.', flags: MessageFlags.Ephemeral });
            }

            const userId = interaction.user.id;

            if (modalType === 'sifrekoymodal') {
                const yeniSifre = interaction.fields.getTextInputValue('yeni_sifre');
                lobi.password = yeniSifre.trim() === '' ? null : yeniSifre;
                await interaction.reply({ content: lobi.password ? `🔒 Lobi şifresi ayarlandı: **${lobi.password}**` : '🔓 Lobi şifresi kaldırıldı.', flags: MessageFlags.Ephemeral });
            }
            else if (modalType === 'sifregirmodal') {
                const girilen = interaction.fields.getTextInputValue('girilen_sifre');
                if (girilen === lobi.password) {
                    lobi.players.add(userId);
                    await interaction.reply({ content: '✅ Şifre doğru! Lobiye katıldın.', flags: MessageFlags.Ephemeral });
                } else {
                    await interaction.reply({ content: '❌ Yanlış şifre!', flags: MessageFlags.Ephemeral });
                }
            }
            else if (modalType === 'surelermodal') {
                const discTime = parseInt(interaction.fields.getTextInputValue('tartisma_suresi'));
                const nightTime = parseInt(interaction.fields.getTextInputValue('gece_suresi'));

                if (isNaN(discTime) || isNaN(nightTime) || discTime < 10 || nightTime < 10) {
                    return await interaction.reply({ content: '⚠️ Lütfen en az 10 saniye olacak şekilde geçerli değerler girin.', flags: MessageFlags.Ephemeral });
                }

                lobi.settings.discussionTime = discTime;
                lobi.settings.nightTime = nightTime;

                await interaction.reply({ content: `⏱️ Süreler güncellendi!\n• Tartışma: **${discTime}s**\n• Gece: **${nightTime}s**`, flags: MessageFlags.Ephemeral });
            }
            else if (modalType === 'yetenekmodal') {
                const hedef = interaction.fields.getTextInputValue('hedef_kisi');
                const rol = lobi.roles[userId] || 'Masum';
                
                await interaction.reply({ 
                    content: `✅ Rolün (**${rol}**) için hedef başarıyla kaydedildi: **${hedef}**`, 
                    flags: MessageFlags.Ephemeral 
                });
            }
        }
    } catch (err) {
        console.error('Etkileşim hatası:', err);
    }
});

async function updateLobbyMessage(interaction, lobbyId) {
    const lobi = lobbies.get(lobbyId);
    if (!lobi) return;

    const playerList = Array.from(lobi.players).map(id => `<@${id}>`).join('\n') || '*Henüz kimse katılmadı.*';
    const pwdStatus = lobi.password ? `🔒 Şifreli Lobi` : `🔓 Açık Lobi`;

    const embed = new EmbedBuilder()
        .setTitle('🎭 Aynen İnandık! - Özel Oyun Lobisi')
        .setDescription(`Yeni bir lobi kuruldu! Arkadaşlarınla katılabilir, şifre koyabilir veya süreleri ayarlayabilirsin.\n\n**Durum:** ${pwdStatus}\n⏱️ **Tartışma Süresi:** ${lobi.settings.discussionTime} sn | **Gece Süresi:** ${lobi.settings.nightTime} sn\n**Mevcut Oyuncular (${lobi.players.size}):**\n${playerList}`)
        .setColor(0x2f3136);

    await interaction.update({ embeds: [embed] });
}

async function setupGameChannelsAndStart(lobi) {
    try {
        const guild = lobi.guild;
        const players = Array.from(lobi.players);
        players.sort(() => Math.random() - 0.5);

        const total = players.length;
        let rolePool = ['Mafya Lideri', 'Doktor', 'Polis', 'Şaklaban', 'Masum', 'Masum'];
        if (total >= 8) rolePool.push('Seri Katil', 'Dedektif');
        if (total >= 10) rolePool.push('Hayatta Kalan', 'Gözlemci');
        while (rolePool.length < total) rolePool.push('Sempatizan');

        rolePool.sort(() => Math.random() - 0.5);

        for (let i = 0; i < total; i++) {
            const uid = players[i];
            lobi.roles[uid] = rolePool[i];
            lobi.alive.add(uid);

            try {
                const user = await client.users.fetch(uid);
                await user.send(`🎭 **Aynen İnandık!** oyunu başladı.\nGizli Rolün: **${rolePool[i]}**\nİyi şanslar! 🤫`);
            } catch (e) {}
        }

        const permissionOverwrites = [
            {
                id: guild.id,
                deny: [PermissionsBitField.Flags.ViewChannel]
            }
        ];

        for (const uid of players) {
            permissionOverwrites.push({
                id: uid,
                allow: [
                    PermissionsBitField.Flags.ViewChannel,
                    PermissionsBitField.Flags.SendMessages,
                    PermissionsBitField.Flags.ReadMessageHistory,
                    PermissionsBitField.Flags.Connect,
                    PermissionsBitField.Flags.Speak
                ]
            });
        }

        const category = await guild.channels.create({
            name: `🎮 Grup Odası (${total} Kişi)`,
            type: ChannelType.GuildCategory,
            permissionOverwrites: permissionOverwrites
        });
        lobi.categoryId = category.id;

        const voiceChannel = await guild.channels.create({
            name: `🔊 Grup Ses Odası`,
            type: ChannelType.GuildVoice,
            parent: category.id,
        });

        const chatChannel = await guild.channels.create({
            name: `💬 grup-sohbet`,
            type: ChannelType.GuildText,
            parent: category.id,
        });

        const deadChannel = await guild.channels.create({
            name: `💬 ölüler-sohbet`,
            type: ChannelType.GuildText,
            parent: category.id,
            permissionOverwrites: [
                {
                    id: guild.id,
                    deny: [PermissionsBitField.Flags.ViewChannel]
                }
            ]
        });

        lobi.channels.push(category.id, voiceChannel.id, chatChannel.id, deadChannel.id);

        for (const userId of players) {
            const member = await guild.members.fetch(userId).catch(() => null);
            if (!member) continue;

            const noteChannel = await guild.channels.create({
                name: `not-${member.user.username}`,
                type: ChannelType.GuildText,
                parent: category.id,
                permissionOverwrites: [
                    { id: guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
                    { id: userId, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] }
                ]
            });

            lobi.channels.push(noteChannel.id);
            lobi.notes[userId] = noteChannel.id;

            await noteChannel.send(`📝 **Kişisel Not Defterin:**\nBu kanal sadece sana özeldir.`);
        }

        let logText = "```prolog\n";
        logText += "---------------------------------------------------------\n";
        logText += " OYUNCU ADI         | ROLÜ               | DURUMU       \n";
        logText += "---------------------------------------------------------\n";

        for (let i = 0; i < total; i++) {
            const uid = players[i];
            const member = await guild.members.fetch(uid).catch(() => null);
            const username = member ? member.user.username : 'Bilinmeyen';
            const role = lobi.roles[uid];
            
            const paddedName = username.slice(0, 18).padEnd(18, ' ');
            const paddedRole = role.slice(0, 18).padEnd(18, ' ');
            const status = "🟢 Hayatta";

            logText += `${paddedName} | ${paddedRole} | ${status}\n`;
        }
        logText += "---------------------------------------------------------\n";
        logText += "```";

        const logChannel = guild.channels.cache.find(c => c.name.includes('bot-logları') && c.type === ChannelType.GuildText);
        if (logChannel) {
            const logEmbed = new EmbedBuilder()
                .setTitle('📊 Oyun Başlangıç Logu & Rol Dağılımı')
                .setDescription(`Lobi ID: \`${lobi.id}\`\nToplam Oyuncu: **${total}**\n\n${logText}`)
                .setColor(0x2f3136)
                .setTimestamp();

            await logChannel.send({ embeds: [logEmbed] });
        }

        await startGameloop(chatChannel, lobi);

    } catch (err) {
        console.error('Kanal kurulum hatası:', err);
    }
}

async function startGameloop(chatChannel, lobi) {
    if (!lobi.started) return;

    let isDay = true;
    let timeLeft = lobi.settings.discussionTime;

    // Sadece Gece vaktinde çıkacak yetenek butonu
    const nightSkillRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`yetenek_${lobi.id}`).setLabel('✨ Rol Yeteneğini Kullan').setStyle(ButtonStyle.Primary)
    );

    const embed = new EmbedBuilder()
        .setTitle('☀️ Gündüz Vakti - Tartışma Başladı!')
        .setDescription(`Topluluk tartışıyor ve suçluyu arıyor.\n\n⏳ **Kalan Süre:** \`${timeLeft} saniye\``)
        .setColor(0x00AE86);

    // Gündüz vakti buton YOKTUR (Gündüz sadece sohbet ve tartışma yapılır)
    const msg = await chatChannel.send({ embeds: [embed], components: [] });
    lobi.timerMessageId = msg.id;

    const interval = setInterval(async () => {
        if (!lobbies.has(lobi.id) || !lobi.started) {
            clearInterval(interval);
            return;
        }

        timeLeft--;

        if (timeLeft <= 0) {
            if (isDay) {
                // Gündüz bitti -> GECE OLDU (Buton görünür)
                isDay = false;
                timeLeft = lobi.settings.nightTime;
                lobi.phase = 'night';

                embed.setTitle('🌙 Gece Vakti - Şehir Uyuyor...')
                .setDescription(`Sokaklar karanlığa büründü. Roller gizlice yeteneklerini kullanıyor.\n\n⏳ **Gece Sona Ermesine Kalan:** \`${timeLeft} saniye\``)
                .setColor(0x7289DA);

                await msg.edit({ embeds: [embed], components: [nightSkillRow] }).catch(() => {});
            } else {
                // Gece bitti -> GÜNDÜZ OLDU (Buton kaldırılır)
                isDay = true;
                timeLeft = lobi.settings.discussionTime;
                lobi.phase = 'day';

                embed.setTitle('☀️ Gündüz Vakti - Tartışma Başladı!')
                .setDescription(`Topluluk tartışıyor ve suçluyu arıyor.\n\n⏳ **Kalan Süre:** \`${timeLeft} saniye\``)
                .setColor(0x00AE86);

                await msg.edit({ embeds: [embed], components: [] }).catch(() => {});
            }
        } else {
            const phaseTitle = isDay ? '☀️ Gündüz Vakti - Tartışma Başladı!' : '🌙 Gece Vakti - Şehir Uyuyor...';
            const phaseDesc = isDay 
                ? `Topluluk tartışıyor ve suçluyu arıyor.\n\n⏳ **Kalan Süre:** \`${timeLeft} saniye\``
                : `Sokaklar karanlığa büründü. Roller gizlice yeteneklerini kullanıyor.\n\n⏳ **Gece Sona Ermesine Kalan:** \`${timeLeft} saniye\``;

            embed.setTitle(phaseTitle).setDescription(phaseDesc);
            
            // Sadece gece modunda buton kalmaya devam eder
            const currentComponents = isDay ? [] : [nightSkillRow];
            await msg.edit({ embeds: [embed], components: currentComponents }).catch(() => {});
        }
    }, 1000);
}

async function cleanupGame(lobi) {
    try {
        const guild = lobi.guild;
        for (const channelId of lobi.channels) {
            const channel = guild.channels.cache.get(channelId);
            if (channel) await channel.delete().catch(() => {});
        }
    } catch (e) {}
    
    for (const [id, data] of lobbies.entries()) {
        if (data === lobi) {
            lobbies.delete(id);
            break;
        }
    }
}

client.login(process.env.DISCORD_TOKEN);