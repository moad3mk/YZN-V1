const {
  Client, GatewayIntentBits, Partials, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle, ChannelType, PermissionFlagsBits
} = require("discord.js");
const fs = require("node:fs");
const path = require("node:path");

// Read Wispbyte's .env file before accessing process.env.
// Existing system environment variables take priority over values in .env.
const ENV_FILE = path.join(__dirname, ".env");
if (fs.existsSync(ENV_FILE)) {
  const envText = fs.readFileSync(ENV_FILE, "utf8").replace(/^\uFEFF/, "");
  for (const line of envText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const equalAt = trimmed.indexOf("=");
    if (equalAt < 1) continue;
    const key = trimmed.slice(0, equalAt).trim();
    let value = trimmed.slice(equalAt + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const PREFIX = process.env.PREFIX || "!";
if (!TOKEN) throw new Error("DISCORD_TOKEN is missing");

const DATA_FILE = path.join(__dirname, "data.json");
const fresh = () => ({
  guilds: {},
  tickets: {},
  points: {},
  history: []
});
let db = fresh();
try { if (fs.existsSync(DATA_FILE)) db = { ...fresh(), ...JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) }; }
catch (e) { console.error("Could not read data.json:", e); }
function save() { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
function guildCfg(guildId) {
  if (!db.guilds[guildId]) db.guilds[guildId] = {
    staffRoles: [], staffRolesByType: {}, seniorRoles: [], closeRoles: [], inspectRoles: [], addPointRoles: [],
    commandChannelId: "", ratingChannelId: "", ticketCategoryId: "",
    typeCategories: {}, panelChannelId: "", panelMessageId: "", settingsPanelChannelId: "", settingsPanelMessageId: ""
  };
  return db.guilds[guildId];
}
function hasRole(member, ids=[]) { return !!member && ids.some(id => member.roles.cache.has(id)); }
function isSenior(member, cfg) { return hasRole(member, cfg.seniorRoles); }
function canInspect(member, cfg) { return isSenior(member, cfg) || hasRole(member, cfg.inspectRoles); }
function canAddPoints(member, cfg) { return isSenior(member, cfg) || hasRole(member, cfg.addPointRoles); }
function staffRolesForType(cfg, type) {
  const specific = cfg.staffRolesByType?.[type] || [];
  return specific.length ? specific : (cfg.staffRoles || []);
}
function allStaffRoleIds(cfg) {
  return [...new Set([...(cfg.staffRoles || []), ...Object.values(cfg.staffRolesByType || {}).flat()])];
}
function isStaff(member, cfg, type) {
  return hasRole(member, staffRolesForType(cfg, type)) || isSenior(member, cfg);
}
function isTicket(ch) { return !!db.tickets[ch.id]; }
function mentionList(ids) { return ids.length ? ids.map(x => `<@&${x}>`).join(" ") : "غير محدد"; }
function baseEmbed(title, description) {
  return new EmbedBuilder().setColor(0x5865F2).setTitle(title).setDescription(description).setTimestamp();
}
function ticketButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_claim").setLabel("استلام").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("ticket_leave").setLabel("ترك").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("ticket_close").setLabel("قفل").setStyle(ButtonStyle.Danger)
  );
}
function mainPanelEmbed() {
  return baseEmbed("MM Tickets", [
    " <:BnOhEba:1504833734648795289> افتح تذكرة باستخدام القائمة بالأسفل",
    "- يرجى قراءة جميع المعلومات بعناية قبل إنشاء تذكرة.",
    "",
    " <:emoji:1449195554977349702> قبل فتح التذكرة",
    "- يجب أن يوافق الطرفان على استخدام وسيط MM قبل فتح تذكرة.",
    "- قد يؤدي إساءة استخدام التذاكر إلى الحظر.",
    "",
    " <:GulfRecPecT:1504836276598341863> كيف يعمل MM",
    "- الحماية تنطبق فقط على الصفقات داخل التذاكر الرسمية.",
    "- الصفقات خارج التذاكر ليست مشمولة بالحماية.",
    "- يمكن للطاقم تأخير أو إيقاف أي صفقة غير آمنة.",
    "",
    " <:emoji:1449161751743435006> الأمان والحماية",
    "- تحقق من هوية أي شخص يدّعي أنه من الطاقم.",
    "- لا تتم إدارة الاستردادات أو النزاعات بعد اكتمال الصفقة.",
    "",
    " <:BnOhEba:1504836394395373588> نظام تكتات الوسطاء",
    "- اختر درجة الوسيط المناسبة لقيمة الصفقة.",
    "- عبّئ النموذج بالمعلومات المطلوبة.",
    "- تأكد أن ضمان الوسيط يغطي قيمة الصفقة بالكامل.",
    "",
    "خذ وقتك، وتحقق من كل شيء، وتداول بمسؤولية."
  ].join("\n"));
}
function ticketTypeMenu() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId("ticket_type").setPlaceholder("اختر نوع الوساطة").addOptions(
      { label: "Junior MM", value: "Junior MM", description: "التريدات الصغيرة" },
      { label: "Reliable MM", value: "Reliable MM", description: "التريدات المتوسطة" },
      { label: "Trusted MM", value: "Trusted MM", description: "التريدات الكبيرة" },
      { label: "MONEY MM", value: "MONEY MM", description: "تريدات الأموال" }
    )
  );
}
function settingsEmbed(cfg) {
  return baseEmbed("لوحة تحكم MM Tickets", [
    "**إعدادات الرتب**",
    ...["Junior MM","Reliable MM","Trusted MM","MONEY MM"].map(type => `رتبة استلام ${type}: ${mentionList(staffRolesForType(cfg, type))}`),
    `رتب القفل الإضافية: ${mentionList(cfg.closeRoles)}`,
    `الرتب العليا: ${mentionList(cfg.seniorRoles)}`,
    `رتب فحص النقاط: ${mentionList(cfg.inspectRoles)}`,
    `رتب إضافة النقاط: ${mentionList(cfg.addPointRoles)}`,
    "",
    "**إعدادات الرومات والكتالوجات**",
    `روم الأوامر: ${cfg.commandChannelId ? `<#${cfg.commandChannelId}>` : "غير محدد"}`,
    `روم التقييم: ${cfg.ratingChannelId ? `<#${cfg.ratingChannelId}>` : "غير محدد"}`,
    ...["Junior MM","Reliable MM","Trusted MM","MONEY MM"].map(type => `كتالوج ${type}: ${cfg.typeCategories?.[type] ? `<#${cfg.typeCategories[type]}>` : "غير محدد"}`),
    `روم لوحة التكتات: ${cfg.panelChannelId ? `<#${cfg.panelChannelId}>` : "غير محدد"}`,
    "",
    "استخدم الأزرار لتعديل الإعدادات، وستتحدث هذه اللوحة تلقائياً بعد كل حفظ."
  ].join("\n"));
}
function settingsRows() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("cfg_staff").setLabel("رتب الاستلام").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("cfg_close").setLabel("رتب القفل").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("cfg_senior").setLabel("الرتب العليا").setStyle(ButtonStyle.Primary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("cfg_inspect").setLabel("رتب فحص النقاط").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("cfg_addpoints").setLabel("رتب إضافة النقاط").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("cfg_channels").setLabel("إعداد الرومات").setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("cfg_category").setLabel("كتالوج التكتات").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("cfg_publish").setLabel("نشر لوحة التكتات").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("cfg_refresh").setLabel("تحديث لوحة التحكم").setStyle(ButtonStyle.Primary)
    )
  ];
}
async function refreshSettingsPanel(guild, cfg) {
  if (!cfg.settingsPanelChannelId || !cfg.settingsPanelMessageId) return;
  try {
    const channel = await guild.channels.fetch(cfg.settingsPanelChannelId);
    if (!channel || !channel.isTextBased()) return;
    const msg = await channel.messages.fetch(cfg.settingsPanelMessageId);
    await msg.edit({ embeds: [settingsEmbed(cfg)], components: settingsRows() });
  } catch (error) {
    console.error("Could not refresh settings panel:", error.message);
  }
}
function rolePicker(customId, placeholder, selected=[]) {
  return new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder)
      .setMinValues(0).setMaxValues(25).setDefaultRoles(...selected)
  );
}
function channelPicker(customId, placeholder, channelType, selected) {
  const menu = new ChannelSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder)
    .setMinValues(0).setMaxValues(1).setChannelTypes(channelType);
  if (selected) menu.setDefaultChannels(selected);
  return new ActionRowBuilder().addComponents(menu);
}
function roleModal(id, title, label, placeholder) {
  const modal = new ModalBuilder().setCustomId(id).setTitle(title);
  const input = new TextInputBuilder().setCustomId("ids").setLabel(label).setStyle(TextInputStyle.Paragraph)
    .setRequired(false).setPlaceholder(placeholder);
  modal.addComponents(new ActionRowBuilder().addComponents(input));
  return modal;
}
function parseIds(s) { return [...new Set((s.match(/\d{17,20}/g) || []))]; }
function addPoint(userId, amount, reason="manual") {
  db.points[userId] = (db.points[userId] || 0) + amount;
  db.history.push({ userId, amount, reason, at: Date.now() });
  save();
}
function sevenDayStats(userId) {
  const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const claims = db.history.filter(x => x.userId === userId && x.at >= since && x.reason === "claim");
  const rows = db.history.filter(x => x.userId === userId && x.at >= since && x.reason === "ticket" && x.includeInInspection !== false);
  return { accepted: claims.length, valid: rows.filter(x=>x.amount > 0).length, points: rows.reduce((n,x)=>n+x.amount,0) };
}
async function replyPrivate(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.followUp({ content, ephemeral: true });
  return interaction.reply({ content, ephemeral: true });
}
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  partials: [Partials.Channel]
});

client.once("ready", () => console.log(`MM Tickets online: ${client.user.tag}`));

client.on("messageCreate", async message => {
  if (!message.guild || message.author.bot) return;
  const cfg = guildCfg(message.guild.id);
  const content = message.content.trim();

  if (content === `${PREFIX}لوحة تحكم`) {
    if (!message.member.permissions.has(PermissionFlagsBits.Administrator) && !isSenior(message.member, cfg))
      return message.reply("هذه اللوحة للرتب العليا أو إدارة السيرفر فقط.");
    const panelMessage = await message.reply({ embeds: [settingsEmbed(cfg)], components: settingsRows() });
    cfg.settingsPanelChannelId = message.channel.id;
    cfg.settingsPanelMessageId = panelMessage.id;
    save();
    return;
  }

  if (isTicket(message.channel)) {
    const t = db.tickets[message.channel.id];
    if (t.assignedId && message.author.id === t.assignedId && content === "+" && !t.plusAt) {
      t.plusAt = Date.now(); save();
      const ratingMention = cfg.ratingChannelId ? `<#${cfg.ratingChannelId}>` : "روم التقييم غير محدد حالياً";
      await message.channel.send({
        content: `كان معك الوسيط <@${t.assignedId}>\nلا تنسى تقييمك في ${ratingMention}`
      }).catch(()=>{});
    }
    if (t.confirm && [t.ownerId, t.partnerId].includes(message.author.id)) {
      const answer = content.replace(/\s/g, "");
      if (answer === "موافق") {
        t.confirm.answers[message.author.id] = "yes";
        await message.react("✅").catch(()=>{});
      }
      if (answer === "رفض") {
        t.confirm.answers[message.author.id] = "no";
        await message.react("❌").catch(()=>{});
      }
      save();
      if (answer === "موافق" || answer === "رفض") {
        if (t.confirm.answers[t.ownerId] === "no" || t.confirm.answers[t.partnerId] === "no") {
          message.channel.send("❌ تم رفض التريد من أحد الطرفين.");
          t.confirm = null; save();
        } else if (t.confirm.answers[t.ownerId] === "yes" && t.confirm.answers[t.partnerId] === "yes") {
          await message.channel.send({ embeds: [baseEmbed("تمت الموافقة على التريد",
            "✅ وافق الطرفان على التريد بنجاح.\n\nيمكن للوسيط الآن إكمال التريد.") ] });
          t.confirm = null; save();
        }
      }
    }
  }

  const args = content.split(/\s+/);
  const cmd = args[0];
  const ticketCommand = isTicket(message.channel) && ["-rename", "-add", "-تاكيد"].includes(cmd);
  if (cfg.commandChannelId && message.channel.id !== cfg.commandChannelId && !ticketCommand) return;

  if (cmd === "-نقاط") {
    const user = message.mentions.users.first() || message.author;
    return message.reply(`⭐ نقاط <@${user.id}>: **${db.points[user.id] || 0}**`);
  }
  if (cmd === "-فحص-نقاط") {
    if (!canInspect(message.member, cfg)) return message.reply("ما عندكش صلاحية استخدام الأمر.");
    const user = message.mentions.users.first();
    if (!user) return message.reply("استعمل: -فحص-نقاط @عضو");
    const s = sevenDayStats(user.id);
    return message.reply({ embeds: [baseEmbed("📊 فحص نقاط الإداري",
      `👤 **وسيط:** <@${user.id}>\n📅 **الفترة:** آخر 7 أيام\n🎫 **التذاكر المستلمة:** ${s.accepted}\n✅ **التذاكر الصحيحة:** ${s.valid}\n⭐ **النقاط المستحقة:** ${s.points}`)] });
  }
  if (cmd === "-اضافة-نقاط") {
    if (!canAddPoints(message.member, cfg)) return message.reply("ما عندكش صلاحية استخدام الأمر.");
    const user = message.mentions.users.first();
    const amount = Number(args.find(x => /^\d+$/.test(x)));
    if (!user || !Number.isInteger(amount) || amount < 1) return message.reply("استعمل: -اضافة-نقاط @عضو عدد");
    addPoint(user.id, amount, "manual");
    return message.reply(`تمت إضافة **${amount}** نقطة إلى <@${user.id}>.`);
  }
  if (cmd === "-نقاط-جميع") {
    const sorted = Object.entries(db.points).sort((a,b)=>b[1]-a[1]);
    const lines = sorted.length ? sorted.map(([id,n],i)=>`**${i+1}.** <@${id}> — **${n}** نقطة`).join("\n") : "لا توجد نقاط مسجلة حالياً.";
    return message.reply({ embeds: [baseEmbed("🏆 قائمة نقاط الوسطاء", lines)] });
  }

  if (isTicket(message.channel)) {
    const t = db.tickets[message.channel.id];
    if (cmd === "-rename") {
      if (!isStaff(message.member, cfg) && message.author.id !== t.ownerId) return message.reply("ما عندكش صلاحية.");
      const name = args.slice(1).join("-").replace(/[^a-zA-Z0-9\u0600-\u06FF-]/g,"").slice(0,90);
      if (!name) return message.reply("استعمل: -rename الاسم");
      await message.channel.setName(name).catch(()=>{});
      return message.reply("تم تغيير اسم التذكرة.");
    }
    if (cmd === "-add") {
      const user = message.mentions.users.first();
      if (!user) return message.reply("استعمل: -add @عضو");
      await message.channel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      return message.reply(`تمت إضافة <@${user.id}> للتذكرة.`);
    }
    if (cmd === "-تاكيد") {
      if (message.author.id !== t.assignedId && !isSenior(message.member,cfg)) return message.reply("الأمر للوسيط المستلم فقط.");
      t.confirm = { answers: {}, ownerId: t.ownerId, partnerId: t.partnerId };
      save();
      return message.channel.send({ embeds: [baseEmbed("تأكيد التريد",
        "**يرجى من الطرفين كتابة:**\n\n✅ **موافق**\n\n❌ **رفض**\n\n> لن يتم احتساب الرسائل إلا من طرفي التريد.")] });
    }
  }
});

client.on("interactionCreate", async interaction => {
  const guild = interaction.guild;
  if (!guild) return;
  const cfg = guildCfg(guild.id);

  if (interaction.isStringSelectMenu() && interaction.customId === "ticket_type") {
    const modal = new ModalBuilder().setCustomId(`ticket_form:${interaction.values[0]}`).setTitle("MM Ticket");
    const fields = [
      ["trade", "التريد بالتفصيل", "اشرح تفاصيل الصفقة"],
      ["partner", "يوزر الطرف الثاني", "اكتب منشن أو ID الطرف الثاني"],
      ["tip", "التيب / الهدية", "اكتب قيمة التيب أو الهدية"]
    ];
    for (const [id,label,placeholder] of fields) modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)
    ));
    return interaction.showModal(modal);
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith("ticket_form:")) {
    await interaction.deferReply({ ephemeral: true });
    const type = interaction.customId.split(":")[1];
    const trade = interaction.fields.getTextInputValue("trade");
    const partnerRaw = interaction.fields.getTextInputValue("partner");
    const tip = interaction.fields.getTextInputValue("tip");
    const mentionedId = (partnerRaw.match(/\d{17,20}/) || [])[0];
    let partner = mentionedId ? await guild.members.fetch(mentionedId).catch(()=>null) : null;
    if (!partner) {
      const wanted = partnerRaw.trim().replace(/^@/, "").toLowerCase();
      const cached = guild.members.cache.filter(m =>
        [m.user.username, m.user.globalName, m.displayName].some(n => n && n.toLowerCase() === wanted)
      );
      if (cached.size === 1) partner = cached.first();
      else if (cached.size > 1) return interaction.editReply("الاسم موجود لأكثر من عضو. استعمل منشن العضو باش نحدده صح.");
      else {
        const results = await guild.members.search({ query: partnerRaw.trim().replace(/^@/, ""), limit: 10 }).catch(()=>null);
        if (results) {
          const exact = results.filter(m =>
            [m.user.username, m.user.globalName, m.displayName].some(n => n && n.toLowerCase() === wanted)
          );
          if (exact.size === 1) partner = exact.first();
          else if (exact.size > 1) return interaction.editReply("الاسم موجود لأكثر من عضو. استعمل منشن العضو باش نحدده صح.");
          else {
            const partial = results.filter(m =>
              [m.user.username, m.user.globalName, m.displayName].some(n => n && n.toLowerCase().includes(wanted))
            );
            if (partial.size === 1) partner = partial.first();
            else if (partial.size > 1) return interaction.editReply("لقيت أكثر من عضو بنفس الاسم تقريباً. استعمل منشن العضو باش نحدده صح.");
          }
        }
      }
    }
    if (!partner) return interaction.editReply("ما لقيتش العضو بالاسم هذا. جرّب اسمه الصحيح أو منشنه.");
    const partnerId = partner.id;
    if (partnerId === interaction.user.id) return interaction.editReply("لازم تختار عضو غيرك للطرف الثاني.");
    const categoryId = cfg.typeCategories[type] || cfg.ticketCategoryId || null;
    const safeName = `mm-${type.toLowerCase().replace(/\s+/g,"-")}-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g,"").slice(0,90);
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory] },
      { id: partnerId, allow: [PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.ReadMessageHistory] }
    ];
    for (const roleId of staffRolesForType(cfg, type)) overwrites.push({ id: roleId, allow: [PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory] });
    for (const roleId of cfg.seniorRoles) overwrites.push({ id: roleId, allow: [PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory] });
    let channel;
    try {
      channel = await guild.channels.create({ name: safeName, type: ChannelType.GuildText, parent: categoryId, permissionOverwrites: overwrites });
    } catch (e) { console.error(e); return interaction.editReply("فشل إنشاء التذكرة. تأكد من صلاحيات البوت والكتالوج المحدد."); }
    db.tickets[channel.id] = { ownerId: interaction.user.id, partnerId, type, trade, tip, assignedId: null, plusAt: null, createdAt: Date.now(), confirm: null };
    save();
    // Close automatically after 15 minutes if no mediator has claimed the ticket.
    setTimeout(async () => {
      const pending = db.tickets[channel.id];
      if (pending && !pending.assignedId) {
        delete db.tickets[channel.id];
        save();
        await channel.send("⏰ تم إغلاق التذكرة تلقائياً لعدم استلامها خلال 15 دقيقة.").catch(()=>{});
        setTimeout(() => channel.delete("MM ticket not claimed within 15 minutes").catch(()=>{}), 3000);
      }
    }, 15 * 60 * 1000);
    const embed = baseEmbed("طلب وسيط",
      ` <:emoji:1449195429584699503> تم إضافة الطرف الثاني إلى التذكرة بنجاح\n\n` +
      `<:emoji:1449161751743435006> الرجاء الانتظار حتى يقوم الوسيط بالرد.\n` +
      "ملاحظة: في حال عدم الرد خلال 15 دقيقة سيتم إغلاق التذكرة (تنبيه فقط؛ الإغلاق الآلي يحتاج تفعيل إعداد إضافي).\n\n" +
      `**نوع التذكرة**\n${type}\n\n**التيب**\n${tip}\n\n**الطرف الثاني**\n<@${partnerId}>\n\n**التريد بالتفصيل**\n${trade}`);
    await channel.send({ content: `<@${interaction.user.id}> <@${partnerId}>`, embeds: [embed], components: [ticketButtons()] });
    return interaction.editReply(`تم فتح تذكرتك: ${channel}`);
  }

  if (interaction.isButton() && interaction.customId.startsWith("cfg_")) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator) && !isSenior(interaction.member,cfg))
      return replyPrivate(interaction,"هذه الإعدادات للرتب العليا أو إدارة السيرفر فقط.");
    const key = interaction.customId;
    if (key === "cfg_refresh") {
      await interaction.deferReply({ ephemeral: true });
      try {
        await refreshSettingsPanel(guild,cfg);
        return interaction.editReply("تم تحديث لوحة التحكم وعرض الإعدادات المحفوظة حالياً.");
      } catch (error) {
        console.error("Settings panel refresh failed:", error);
        return interaction.editReply("تعذر تحديث اللوحة. تأكد أن رسالة لوحة التحكم ما زالت موجودة وأن البوت يملك صلاحية إدارة الرسائل.");
      }
    }
    if (key === "cfg_publish") {
      await interaction.deferReply({ ephemeral: true });
      try {
        const ch = cfg.panelChannelId ? await guild.channels.fetch(cfg.panelChannelId).catch(()=>null) : interaction.channel;
        if (!ch || !ch.isTextBased()) return interaction.editReply("روم لوحة التكتات غير محدد أو غير صالح. اختاره من إعداد الرومات أولاً.");
        const me = await guild.members.fetchMe();
        const perms = ch.permissionsFor(me);
        if (!perms?.has(PermissionFlagsBits.ViewChannel) || !perms?.has(PermissionFlagsBits.SendMessages) || !perms?.has(PermissionFlagsBits.EmbedLinks)) {
          return interaction.editReply("ما نقدرش ننشر في الروم المحدد. أعطِ البوت صلاحيات مشاهدة الروم وإرسال الرسائل وإرفاق الروابط.");
        }
        const sent = await ch.send({ embeds: [mainPanelEmbed()], components: [ticketTypeMenu()] });
        cfg.panelChannelId = ch.id; cfg.panelMessageId = sent.id; save();
        await refreshSettingsPanel(guild,cfg);
        return interaction.editReply(`تم نشر لوحة فتح التكتات بنجاح في <#${ch.id}>.`);
      } catch (error) {
        console.error("Ticket panel publish failed:", error);
        return interaction.editReply("فشل إرسال لوحة التكتات. راجع صلاحيات البوت في الروم المحدد، ثم جرّب مرة ثانية.");
      }
    }
    if (key === "cfg_staff") {
      const types = ["Junior MM","Reliable MM","Trusted MM","MONEY MM"];
      return interaction.reply({ content: "اختار رتبة الاستلام لكل نوع تكت من القوائم:", ephemeral: true,
        components: types.map((type,i)=>rolePicker(`pick_staff:${i}`, `رتبة استلام ${type}`, cfg.staffRolesByType?.[type] || [])) });
    }
    const roleKeys = { cfg_close:["closeRoles","رتب القفل"], cfg_senior:["seniorRoles","الرتب العليا"], cfg_inspect:["inspectRoles","رتب فحص النقاط"], cfg_addpoints:["addPointRoles","رتب إضافة النقاط"] };
    if (roleKeys[key]) {
      const [prop,label] = roleKeys[key];
      return interaction.reply({ content: `اختار ${label} من القائمة:`, ephemeral: true,
        components: [rolePicker(`pick_role:${prop}`, `اختار ${label}`, cfg[prop] || [])] });
    }
    if (key === "cfg_channels") {
      return interaction.reply({ content: "اختار الرومات مباشرة من القوائم. تم حذف خانة كتالوج التكتات من إعدادات الرومات:", ephemeral: true,
        components: [
          channelPicker("pick_channel:commands", "اختار روم الأوامر", ChannelType.GuildText, cfg.commandChannelId),
          channelPicker("pick_channel:rating", "اختار روم التقييم", ChannelType.GuildText, cfg.ratingChannelId),
          channelPicker("pick_channel:panel", "اختار روم لوحة فتح التكتات", ChannelType.GuildText, cfg.panelChannelId)
        ] });
    }
    if (key === "cfg_category") {
      const types = ["Junior MM","Reliable MM","Trusted MM","MONEY MM"];
      return interaction.reply({ content: "اختار كتالوج (Category) لكل نوع تكت:", ephemeral: true,
        components: types.map((type,i)=>channelPicker(`pick_catalog:${i}`, `كتالوج ${type}`, ChannelType.GuildCategory, cfg.typeCategories?.[type])) });
    }
  }

  if (interaction.isRoleSelectMenu() && interaction.customId.startsWith("pick_staff:")) {
    const i = Number(interaction.customId.split(":")[1]);
    const types = ["Junior MM","Reliable MM","Trusted MM","MONEY MM"];
    if (!Number.isInteger(i) || !types[i]) return replyPrivate(interaction,"اختيار غير صالح.");
    cfg.staffRolesByType = cfg.staffRolesByType || {};
    cfg.staffRolesByType[types[i]] = interaction.values;
    save(); await refreshSettingsPanel(guild,cfg);
    return replyPrivate(interaction,`تم حفظ رتب استلام ${types[i]}.`);
  }
  if (interaction.isRoleSelectMenu() && interaction.customId.startsWith("pick_role:")) {
    const prop = interaction.customId.split(":")[1];
    if (!["closeRoles","seniorRoles","inspectRoles","addPointRoles"].includes(prop)) return replyPrivate(interaction,"اختيار غير صالح.");
    cfg[prop] = interaction.values; save(); await refreshSettingsPanel(guild,cfg);
    return replyPrivate(interaction,"تم حفظ الرتب وتحديث لوحة التحكم.");
  }
  if (interaction.isChannelSelectMenu() && interaction.customId.startsWith("pick_channel:")) {
    const key = interaction.customId.split(":")[1];
    if (!["commands","rating","panel"].includes(key)) return replyPrivate(interaction,"اختيار غير صالح.");
    const prop = key === "commands" ? "commandChannelId" : key === "rating" ? "ratingChannelId" : "panelChannelId";
    cfg[prop] = interaction.values[0] || "";
    save(); await refreshSettingsPanel(guild,cfg);
    return replyPrivate(interaction, key === "commands" ? "تم حفظ روم الأوامر." : key === "rating" ? "تم حفظ روم التقييم." : "تم حفظ روم لوحة التكتات.");
  }
  if (interaction.isChannelSelectMenu() && interaction.customId.startsWith("pick_catalog:")) {
    const i = Number(interaction.customId.split(":")[1]);
    const types = ["Junior MM","Reliable MM","Trusted MM","MONEY MM"];
    if (!Number.isInteger(i) || !types[i]) return replyPrivate(interaction,"اختيار غير صالح.");
    cfg.typeCategories = cfg.typeCategories || {};
    cfg.typeCategories[types[i]] = interaction.values[0] || "";
    save(); await refreshSettingsPanel(guild,cfg);
    return replyPrivate(interaction,`تم حفظ كتالوج ${types[i]}.`);
  }

  if (interaction.isModalSubmit() && interaction.customId === "save_staff_by_type") {
    const types = ["Junior MM","Reliable MM","Trusted MM","MONEY MM"];
    cfg.staffRolesByType = cfg.staffRolesByType || {};
    for (let i=0;i<types.length;i++) cfg.staffRolesByType[types[i]] = parseIds(interaction.fields.getTextInputValue(`r${i}`));
    save();
    await refreshSettingsPanel(guild, cfg);
    return replyPrivate(interaction,"تم حفظ رتب الاستلام الأربعة، كل رتبة مرتبطة بنوع تكتها.");
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith("save_roles:")) {
    const prop = interaction.customId.split(":")[1];
    cfg[prop] = parseIds(interaction.fields.getTextInputValue("ids")); save();
    await refreshSettingsPanel(guild, cfg);
    return replyPrivate(interaction,"تم حفظ الرتب بنجاح.");
  }
  if (interaction.isModalSubmit() && interaction.customId === "save_channels") {
    const get = id => (interaction.fields.getTextInputValue(id).match(/\d{17,20}/)||[])[0] || "";
    cfg.commandChannelId = get("commands"); cfg.ratingChannelId = get("rating"); cfg.ticketCategoryId = get("category"); save();
    await refreshSettingsPanel(guild, cfg);
    return replyPrivate(interaction,"تم حفظ إعدادات الرومات.");
  }
  if (interaction.isModalSubmit() && interaction.customId === "save_categories") {
    const types = ["Junior MM","Reliable MM","Trusted MM","MONEY MM"];
    for (let i=0;i<types.length;i++) cfg.typeCategories[types[i]] = (interaction.fields.getTextInputValue(`c${i}`).match(/\d{17,20}/)||[])[0] || "";
    save();
    await refreshSettingsPanel(guild, cfg);
    return replyPrivate(interaction,"تم حفظ كتالوجات أنواع التكتات.");
  }

  if (interaction.isButton() && ["ticket_claim","ticket_leave","ticket_close"].includes(interaction.customId)) {
    const t = db.tickets[interaction.channel.id];
    if (!t) return replyPrivate(interaction,"هذه التذكرة غير مسجلة في النظام.");
    if (interaction.customId === "ticket_claim") {
      if (!isStaff(interaction.member,cfg,t.type)) return replyPrivate(interaction,"ما عندكش رتبة استلام مخصصة لنوع التذكرة هذه.");
      if (t.assignedId) return replyPrivate(interaction,`<:BnOhEba:1504832716263133206> - عـزيـزي الإداري.\n\n> هـذة الـتـذكـرة مُـسـتـلـمـة بـالـفـعـل مـن قـبـل <@${t.assignedId}>`);
      t.assignedId = interaction.user.id;
      db.history.push({ userId: interaction.user.id, amount: 0, reason: "claim", at: Date.now(), channelId: interaction.channel.id });
      save();
      await interaction.channel.permissionOverwrites.edit(interaction.user.id,{ ViewChannel:true,SendMessages:true,ReadMessageHistory:true });
      for (const roleId of [...allStaffRoleIds(cfg),...cfg.seniorRoles]) {
        await interaction.channel.permissionOverwrites.edit(roleId,{ ViewChannel:true,SendMessages:false,ReadMessageHistory:true }).catch(()=>{});
      }
      await interaction.channel.send({ embeds: [baseEmbed("تم استلام التذكرة", `عزيزي العضو، تم استلام تذكرتك من قبل الوسيط <@${interaction.user.id}>.\n\nيرجى انتظار الوسيط لإكمال إجراءات التريد.`)] });
      return replyPrivate(interaction,"تم استلام التذكرة بنجاح.");
    }
    if (interaction.customId === "ticket_leave") {
      if (t.assignedId !== interaction.user.id) return replyPrivate(interaction,"زر الترك متاح للوسيط المستلم فقط.");
      const old = t.assignedId; t.assignedId = null; t.plusAt = null; save();
      for (const roleId of [...allStaffRoleIds(cfg),...cfg.seniorRoles]) await interaction.channel.permissionOverwrites.edit(roleId,{ViewChannel:true,SendMessages:true,ReadMessageHistory:true}).catch(()=>{});
      await interaction.channel.send({ embeds: [baseEmbed("تم ترك التذكرة", `قام الوسيط <@${old}> بترك التذكرة.\n\nيمكن الآن لأي وسيط مؤهل استلامها.`)] });
      return replyPrivate(interaction,"تم ترك التذكرة.");
    }
    if (interaction.customId === "ticket_close") {
      const allowed = t.assignedId === interaction.user.id || isSenior(interaction.member,cfg) || hasRole(interaction.member,cfg.closeRoles);
      if (!allowed) return replyPrivate(interaction,"القفل متاح للوسيط المستلم والرتب العليا والرتب المحددة فقط.");
      const closer = interaction.user.id;
      const mediatorId = t.assignedId;
      const earned = !!mediatorId;
      if (mediatorId) {
        db.history.push({
          userId: mediatorId,
          amount: 1,
          reason: "ticket",
          includeInInspection: !!t.plusAt,
          at: Date.now(),
          channelId: interaction.channel.id,
          closedBy: closer
        });
        db.points[mediatorId] = (db.points[mediatorId] || 0) + 1;
      }
      delete db.tickets[interaction.channel.id]; save();
      await interaction.reply({ content: earned ? (t.plusAt ? "تم إغلاق التذكرة واحتساب نقطة للوسيط، وتم تسجيلها في الفحص." : "تم إغلاق التذكرة واحتساب نقطة للوسيط، دون إدخالها في فحص النقاط.") : "تم إغلاق التذكرة. لم تُحتسب نقطة لعدم وجود وسيط مستلم.", ephemeral: true });
      setTimeout(()=>interaction.channel.delete("MM ticket closed").catch(()=>{}),2500);
    }
  }
});

client.login(TOKEN);
