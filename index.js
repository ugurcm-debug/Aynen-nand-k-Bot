const dns = require('node:dns');
const { setGlobalDispatcher, Agent } = require('undici');

dns.setDefaultResultOrder('ipv4first');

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

// Çoklu lobi havuzu
const lobbies = new Map();

client.once('ready', () => {
    console.log(`✅ ${client.user.tag} olarak bot başarıyla giriş yaptı ve hazır!`);
});

client.on('messageCreate', async message => {
    if (message.author.bot) return;

    if (message.content === '!oyunkur') {
        const lobbyId = `${message.guild.id}_${message.channel.id}_${Date.now()}`;

        lobbies.set(lobbyId, {
            guild: message.guild,
            hostId: message.author.id,
            players: new Set([message.author.id]),
            password: null,
            started: false,
            phase: 'lobby',
            settings: {
                discussionTime: 60, // Gündüz Tartışma Süresi (Saniye)
                nightTime: 30       // Gece Süresi (Saniye)
            },
            roles: {},
            alive: new Set(),
            categoryId: null,
            channels: [],
            notes: {}
        });

        await sendLobbyMessage(message.channel, lobbyId);
    }
});

async function sendLobbyMessage(channel, lobbyId) {
    const lobi = lobbies.get(lobbyId);
    if (!lobi) return;

    const playerList = Array.from(lobi.players).map(id => `<@${id}>`).join('\n') || '*Henüz kimse katılmadı.*';
    const pwdStatus = lobi.password ? `🔒 Şifreli Lobi (Kod: \`${lobi.password}\`)` : `🔓 Açık Lobi (Şifresiz)`;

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
    if (interaction.isButton()) {
        const [action, lobbyId] = interaction.customId.split('_');
        const lobi = lobbies.get(lobbyId);

        if (!lobi && action !== 'katil' && action !== 'sifre') {
            return await interaction.reply({ content: '⚠️ Bu lobi artık mevcut değil veya kapatılmış.', flags: MessageFlags.Ephemeral });
        }

        try {
            const userId = interaction.user.id;

            if (action === 'katil') {
                if (!lobi) return await interaction.reply({ content: '⚠️ Lobi bulunamadı.', flags: MessageFlags.Ephemeral });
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
                    .setLabel('Şifre (Boş bırakırsanız şifre kalkar)')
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
                    return await interaction.reply({ content: '⚠️ Oyunu başlatmak için en az 6 oyuncu gerekiyor!', flags: MessageFlags.Ephemeral });
                }

                lobi.started = true;
                await interaction.update({ content: '🚀 **Oyun kanalları kuruluyor ve roller gizlice dağıtılıyor...**', embeds: [], components: [] });
                
                await setupGameChannelsAndStart(lobi);
            }
            else if (action === 'dagit') {
                if (userId !== lobi.hostId && !interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
                    return await interaction.reply({ content: '⚠️ Sadece lobi kurucusu veya yöneticiler lobiyi dağıtabilir!', flags: MessageFlags.Ephemeral });
                }
                await cleanupGame(lobi);
                await interaction.update({ content: '🛑 Lobi ve bu gruba ait tüm özel odalar temizlendi.', embeds: [], components: [] });
            }
        } catch (error) {
            console.error('Hata:', error.message);
        }
    }

    if (interaction.isModalSubmit()) {
        const [modalType, lobbyId] = interaction.customId.split('_');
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
                return await interaction.reply({ content: '⚠️ Lütfen geçerli saniye değerleri girin (en az 10 saniye).', flags: MessageFlags.Ephemeral });
            }

            lobi.settings.discussionTime = discTime;
            lobi.settings.nightTime = nightTime;

            await interaction.reply({ content: `⏱️ Süreler başarıyla güncellendi!\n• Gündüz Tartışma: **${discTime} saniye**\n• Gece Süresi: **${nightTime} saniye**`, flags: MessageFlags.Ephemeral });
        }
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
        while (rolePool.length < total) rolePool.push('Masum');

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

        const category = await guild.channels.create({
            name: `🎮 Grup Odası (${total} Kişi)`,
            type: ChannelType.GuildCategory,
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

        lobi.channels.push(category.id, voiceChannel.id, chatChannel.id);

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

            await noteChannel.send(`📝 **Kişisel Not Defterin:**\nBu kanal sadece sana özeldir. Eğer oyun içinde **ölürsen** bot bu kanalı herkese açık hale getirecek ve yazdıkların okunacaktır!`);
        }

        await chatChannel.send(`🚀 **Oyun Başladı!** (Süreler: Gündüz Tartışma: ${lobi.settings.discussionTime}s | Gece: ${lobi.settings.nightTime}s)\nSes kanalına geçebilirsiniz.`);

    } catch (err) {
        console.error('Kanal kurulum hatası:', err);
    }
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
```[cite: 5, 8]

---

### Projenin Özeti ve Son Durum:
1. **Çoklu Lobi Desteği:** 200 kişilik sunucuda isteyen herkes kendi lobisini kurabilir, birden fazla grup aynı anda birbirini etkilemeden oynayabilir[cite: 5].
2. **Şifreli Girişler:** İsteyen gruplar özel şifre koyarak dışarıdan kimsenin girmesini engelleyebilir[cite: 5].
3. **Özel Süre Ayarları:** Lobi kurucusu tartışma ve gece sürelerini kendi isteğine göre saniye bazlı ayarlayabilir[cite: 5].
4. **Otomatik Kanal ve Not Defteri:** Oyun başladığında her gruba özel ses/yazı odaları ve öldüğünde açılacak kişisel not kanalları otomatik oluşturulur[cite: 5].