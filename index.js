
console.log("FILE STARTED");

const {
  Client,
  GatewayIntentBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  REST,
  Routes
} = require("discord.js");

const express = require("express");
const { MongoClient } = require("mongodb");

const app = express();
app.use(express.json());

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// ===== ENV =====
const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const STATS_CHANNEL_ID = process.env.STATS_CHANNEL_ID;
const MONGO_URI = process.env.MONGO_URI;
let mongoClient;
let casinoUsersCollection;

const SALES_LOG_CHANNEL_ID =
  process.env.SALES_LOG_CHANNEL_ID || "1480671768254615719";

const CASINO_LOG_CHANNEL_ID =
  process.env.CASINO_LOG_CHANNEL_ID || "1497281527954935988";

const WELCOME_CHANNEL_ID =
  process.env.WELCOME_CHANNEL_ID || "1480671767939776737";

const UPDATE_INTERVAL_MS = Number(
  process.env.UPDATE_INTERVAL_MS || 60000
);

const DELETE_WELCOME_AFTER_MS = Number(
  process.env.DELETE_WELCOME_AFTER_MS || 3000
);

// ===== ROLE IDS =====
const SOCIAL_ROLE_ID = process.env.SOCIAL_ROLE_ID;
const STOCK_ROLE_ID = process.env.STOCK_ROLE_ID;
const ANNOUNCEMENT_ROLE_ID = process.env.ANNOUNCEMENT_ROLE_ID;

// only this role can use /setuproles, /tiktokpost and !add coins
const ROLE_PANEL_MANAGER_ROLE_ID =
  process.env.ROLE_PANEL_MANAGER_ROLE_ID || "1480671765909733472";

// users with this role get bigger daily reward
const DAILY_BONUS_ROLE_ID =
  process.env.DAILY_BONUS_ROLE_ID || "1480671765889024111";

// ===== TIKTOK ENV =====
const TIKTOK_NOTIFY_CHANNEL_ID = process.env.TIKTOK_NOTIFY_CHANNEL_ID;
const TIKTOK_ROLE_ID = process.env.TIKTOK_ROLE_ID;
const TIKTOK_PROFILE_URL =
  process.env.TIKTOK_PROFILE_URL || "https://www.tiktok.com/";
const TIKTOK_WEBHOOK_SECRET =
  process.env.TIKTOK_WEBHOOK_SECRET || "changeme";

// ===== AUTO REACT SETTINGS =====
const AUTO_REACT_CHANNEL_ID = "1480671767939776740";
const AUTO_REACT_EMOJI_ID = "1483506215739850812";
// logo
const PANEL_LOGO_URL =
  "https://cdn.discordapp.com/attachments/1462866074436636706/1490289826472132660/Gemini_Generated_Image_-removebg-preview-removebg-preview.png?ex=69d3840e&is=69d2328e&hm=5a039423311fc6b23026240b4083df2ad77f49bb7f5ae1bf225ea9b9940ca634&";

// ===== CHECK ENV =====
function checkEnv() {
  const missing = [];

  if (!DISCORD_TOKEN) missing.push("DISCORD_TOKEN");
  if (!CLIENT_ID) missing.push("CLIENT_ID");
  if (!GUILD_ID) missing.push("GUILD_ID");
  if (!STATS_CHANNEL_ID) missing.push("STATS_CHANNEL_ID");
  if (!MONGO_URI) missing.push("MONGO_URI");
  if (!SOCIAL_ROLE_ID) missing.push("SOCIAL_ROLE_ID");
  if (!STOCK_ROLE_ID) missing.push("STOCK_ROLE_ID");
  if (!ANNOUNCEMENT_ROLE_ID) missing.push("ANNOUNCEMENT_ROLE_ID");
  if (!TIKTOK_NOTIFY_CHANNEL_ID) missing.push("TIKTOK_NOTIFY_CHANNEL_ID");
  if (!TIKTOK_ROLE_ID) missing.push("TIKTOK_ROLE_ID");

  if (missing.length > 0) {
    console.error("Missing ENV:", missing.join(", "));
    process.exit(1);
  }
}

// ===== PARSE SALES =====
function extractQuantities(text) {
  if (!text) return [];

  const matches = [...String(text).matchAll(/(\d+)\s*[x×]/gi)];
  return matches
    .map((m) => Number(m[1]))
    .filter((n) => !Number.isNaN(n) && n > 0);
}

function getQuantityFromEmbed(embed) {
  let total = 0;

  if (Array.isArray(embed.fields)) {
    for (const field of embed.fields) {
      const fieldName = String(field.name || "").toLowerCase();
      const fieldValue = String(field.value || "");

      if (fieldName.includes("price")) {
        const nums = extractQuantities(fieldValue);
        for (const num of nums) total += num;
      }
    }
  }

  if (total === 0) {
    const blob = [
      embed.title || "",
      embed.description || "",
      ...(Array.isArray(embed.fields)
        ? embed.fields.flatMap((field) => [field.name || "", field.value || ""])
        : [])
    ].join("\n");

    const nums = extractQuantities(blob);
    for (const num of nums) total += num;
  }

  return total;
}

async function getTotalSold(channel) {
  let total = 0;
  let lastId = undefined;
  let pages = 0;

  while (true) {
    const options = { limit: 100 };
    if (lastId) options.before = lastId;

    const messages = await channel.messages.fetch(options);
    if (!messages.size) break;

    for (const msg of messages.values()) {
      if (!msg.embeds?.length) continue;

      for (const embed of msg.embeds) {
        const title = String(embed.title || "").toLowerCase();
        const description = String(embed.description || "").toLowerCase();

        const looksLikeSale =
          title.includes("new sale") ||
          description.includes("you have just made a new sale");

        if (!looksLikeSale) continue;

        const qty = getQuantityFromEmbed(embed);
        total += qty;
      }
    }

    lastId = messages.last().id;
    pages += 1;

    if (messages.size < 100) break;
    if (pages >= 50) break;
  }

  console.log("TOTAL SOLD:", total);
  return total;
}

async function updateStats() {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const statsChannel = await guild.channels.fetch(STATS_CHANNEL_ID);
    const salesChannel = await guild.channels.fetch(SALES_LOG_CHANNEL_ID);

    if (!statsChannel) {
      console.log("Stats channel not found");
      return;
    }

    if (!salesChannel) {
      console.log("Sales log channel not found");
      return;
    }

    const sold = await getTotalSold(salesChannel);
    const name = `🟤〢Products sold : ${sold}`;

    if (statsChannel.name !== name) {
      await statsChannel.setName(name);
      console.log("UPDATED:", name);
    } else {
      console.log("NO CHANGE:", name);
    }
  } catch (err) {
    console.error("STATS ERROR:", err);
  }
}

// ===== ROLE PANEL =====
function buildButtons() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("social")
        .setLabel("Social")
        .setStyle(ButtonStyle.Secondary),

      new ButtonBuilder()
        .setCustomId("stock")
        .setLabel("Stock")
        .setStyle(ButtonStyle.Secondary),

      new ButtonBuilder()
        .setCustomId("announcement")
        .setLabel("Announcement")
        .setStyle(ButtonStyle.Secondary)
    )
  ];
}

function buildRolePanelEmbed() {
  return {
    color: 0x225f4e,
    title: "🎛️ Niro Market • Role Panel",
    description:
      "Choose the notifications you want to receive and keep your server feed clean.\n\n" +
      "📱 **Social** — Social related updates and drops\n" +
      "📦 **Stock** — Restocks, new stock and product updates\n" +
      "📢 **Announcement** — Important server and store announcements\n\n" +
      "✨ Press any button below to add or remove a role instantly.",
    thumbnail: {
      url: PANEL_LOGO_URL
    },
    footer: {
      text: "Niro Market • Notification System"
    }
  };
}

// ===== TIKTOK NOTIFY =====
function buildTikTokEmbed({ videoUrl, caption }) {
  return {
    color: 0xff0050,
    title: "🎵 New TikTok Uploaded",
    description:
      "A new TikTok has just been uploaded.\n\n" +
      (caption ? `**Caption:** ${caption}\n\n` : "") +
      `🔗 **Watch here:** ${videoUrl || TIKTOK_PROFILE_URL}`,
    thumbnail: {
      url: PANEL_LOGO_URL
    },
    footer: {
      text: "Niro Market • TikTok Notifications"
    }
  };
}

async function sendTikTokNotification({ videoUrl, caption }) {
  const guild = await client.guilds.fetch(GUILD_ID);
  const channel = await guild.channels.fetch(TIKTOK_NOTIFY_CHANNEL_ID);

  if (!channel) {
    throw new Error("TikTok notify channel not found");
  }

  if (
    channel.type !== ChannelType.GuildText &&
    channel.type !== ChannelType.GuildAnnouncement
  ) {
    throw new Error("TikTok notify channel is not a text/announcement channel");
  }

  await channel.send({
    content: `<@&${TIKTOK_ROLE_ID}>`,
    embeds: [buildTikTokEmbed({ videoUrl, caption })]
  });
}

async function registerCommands() {
  const commands = [
    new SlashCommandBuilder()
      .setName("setuproles")
      .setDescription("Send the role panel")
      .toJSON(),

    new SlashCommandBuilder()
      .setName("tiktokpost")
      .setDescription("Send a TikTok notification")
      .addStringOption((option) =>
        option
          .setName("link")
          .setDescription("TikTok video link")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("caption")
          .setDescription("TikTok caption")
          .setRequired(false)
      )
      .toJSON()
  ];

  const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

  await rest.put(
    Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
    { body: commands }
  );

  console.log("COMMANDS REGISTERED");
}

async function toggleMemberRole(interaction, roleId, roleName) {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({
      content: "This can only be used inside a server.",
      ephemeral: true
    });
    return;
  }

  const member = await guild.members.fetch(interaction.user.id);
  const role = await guild.roles.fetch(roleId);

  if (!role) {
    await interaction.reply({
      content: `I could not find the role **${roleName}**.`,
      ephemeral: true
    });
    return;
  }

  const hasRole = member.roles.cache.has(roleId);

  if (hasRole) {
    await member.roles.remove(roleId);
    await interaction.reply({
      content: `❌ Removed **${roleName}**`,
      ephemeral: true
    });
  } else {
    await member.roles.add(roleId);
    await interaction.reply({
      content: `✅ Added **${roleName}**`,
      ephemeral: true
    });
  }
}

// ===== PREFIX CASINO =====
const CASINO_PREFIX = process.env.CASINO_PREFIX || "!";
const CASINO_START_BALANCE = Number(process.env.CASINO_START_BALANCE || 0);
const CASINO_DAILY_AMOUNT = 20;
const CASINO_DAILY_BONUS_ROLE_AMOUNT = 40;
const CASINO_MIN_BET = 1;

const activeMinesGames = new Map();
const pendingMinesSetups = new Map();
const activeBlackjackGames = new Map();
const activeHiLoGames = new Map();

async function connectMongo() {
  mongoClient = new MongoClient(MONGO_URI);
  await mongoClient.connect();

  const db = mongoClient.db("niro_market");
  casinoUsersCollection = db.collection("casino_users");

  await casinoUsersCollection.createIndex({ userId: 1 }, { unique: true });
  console.log("MONGODB CONNECTED");
}

async function getCasinoUser(userId) {
  let user = await casinoUsersCollection.findOne({ userId });

  if (!user) {
    user = {
      userId,
      balance: CASINO_START_BALANCE,
      lastDaily: 0,
      wins: 0,
      losses: 0,
      wagered: 0,
      profit: 0
    };

    await casinoUsersCollection.insertOne(user);
  }

  return user;
}

async function takeBet(userId, bet) {
  await casinoUsersCollection.updateOne(
    { userId },
    {
      $inc: {
        balance: -bet,
        wagered: bet
      }
    },
    { upsert: true }
  );

  return getCasinoUser(userId);
}

function formatCoins(amount) {
  return `${Math.floor(amount).toLocaleString("en-US")} coins`;
}

async function validateBet(message, rawBet, usageCommand = "bj") {
  const bet = Math.floor(Number(rawBet));

  if (!Number.isFinite(bet) || bet <= 0) {
    return { ok: false, error: `Usage example: \`${CASINO_PREFIX}${usageCommand} ${CASINO_MIN_BET}\`` };
  }

  if (bet < CASINO_MIN_BET) {
    return {
      ok: false,
      error: `Minimum bet is **${formatCoins(CASINO_MIN_BET)}**.`
    };
  }

  const user = await getCasinoUser(message.author.id);

  if (user.balance < bet) {
    return {
      ok: false,
      error: `Not enough coins. Your balance is **${formatCoins(user.balance)}**.`
    };
  }

  return { ok: true, bet, user };
}

async function addCoinsToUser(userId, amount) {
  await getCasinoUser(userId);
  await casinoUsersCollection.updateOne(
    { userId },
    { $inc: { balance: amount } }
  );
  return getCasinoUser(userId);
}

async function addCasinoWin(userId, amountWon, bet) {
  await casinoUsersCollection.updateOne(
    { userId },
    {
      $inc: {
        balance: amountWon,
        wins: 1,
        profit: amountWon - bet
      }
    },
    { upsert: true }
  );

  return getCasinoUser(userId);
}

async function addCasinoLoss(userId, bet) {
  await casinoUsersCollection.updateOne(
    { userId },
    {
      $inc: {
        losses: 1,
        profit: -bet
      }
    },
    { upsert: true }
  );

  return getCasinoUser(userId);
}

async function addCasinoPush(userId, bet) {
  await casinoUsersCollection.updateOne(
    { userId },
    { $inc: { balance: bet } },
    { upsert: true }
  );

  return getCasinoUser(userId);
}

function hasActiveGame(userId, channelId) {
  const mines = [...activeMinesGames.values()].find(
    (g) => g.userId === userId && g.channelId === channelId
  );
  const bj = [...activeBlackjackGames.values()].find(
    (g) => g.userId === userId && g.channelId === channelId
  );
  const hilo = [...activeHiLoGames.values()].find(
    (g) => g.userId === userId && g.channelId === channelId
  );
  return mines || bj || hilo;
}

// ===== MINES =====
const MINES_BOARD_SIZE = 25;
const MINES_ROW_SIZE = 5;

function minesMultiplier(safePicks, mineCount) {
  if (safePicks <= 0) return 1;

  const safeTiles = MINES_BOARD_SIZE - mineCount;
  if (safePicks > safeTiles) return 1;

  let multiplier = 1;

  for (let i = 0; i < safePicks; i++) {
    multiplier *= (MINES_BOARD_SIZE - i) / (safeTiles - i);
  }

  return Math.max(1.01, multiplier * 0.95);
}

function createMinesSet(mineCount) {
  const mines = new Set();
  while (mines.size < mineCount) mines.add(Math.floor(Math.random() * MINES_BOARD_SIZE));
  return mines;
}

function buildMinesBombRows(setup, ended = false) {
  const rows = [];

  for (let r = 0; r < 5; r++) {
    const row = new ActionRowBuilder();

    for (let c = 0; c < 5; c++) {
      const bombCount = r * 5 + c + 1;
      if (bombCount > 24) break;

      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`minesbombs:${setup.id}:${bombCount}`)
          .setLabel(String(bombCount))
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(ended)
      );
    }

    rows.push(row);
  }

  return rows;
}

function buildMinesBombEmbed(setup) {
  return {
    color: 0x225f4e,
    title: "💣 Mines • Choose Bombs",
    description:
      `${setup.userMention}, choose how many bombs you want to play with.\n\n` +
      `Bet: **${formatCoins(setup.bet)}**\n` +
      `Bombs: **1 - 24**\n\n` +
      `More bombs = bigger multiplier, but higher risk.`,
    thumbnail: { url: PANEL_LOGO_URL },
    footer: { text: "Niro Market Casino • Fake coins only" }
  };
}

function buildMinesRows(game, ended = false, revealedMine = null) {
  const rows = [];
  const cashoutSlotIndex = MINES_BOARD_SIZE - 1; // bottom-right button

  for (let r = 0; r < MINES_ROW_SIZE; r++) {
    const row = new ActionRowBuilder();

    for (let c = 0; c < MINES_ROW_SIZE; c++) {
      const index = r * MINES_ROW_SIZE + c;
      const isPicked = game.picked.has(index);
      const isMine = game.mines.has(index);

      // Discord allows max 5 action rows and 25 buttons per message.
      // A 5x5 Mines board already uses all 25 slots, so Cashout must use
      // one fixed slot. We keep it always at the bottom-right so the UI
      // does not move around or follow the user's last pick.
      if (!ended && index === cashoutSlotIndex) {
        row.addComponents(
          new ButtonBuilder()
            .setCustomId(`minescash:${game.id}`)
            .setLabel(`💰 Cashout ${formatCoins(game.currentWin)}`)
            .setStyle(ButtonStyle.Success)
            .setDisabled(game.picked.size === 0)
        );
        continue;
      }

      const button = new ButtonBuilder()
        .setCustomId(`mines:${game.id}:${index}`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(ended || isPicked);

      if (ended && isMine) {
        button
          .setLabel(index === revealedMine ? "💥" : "💣")
          .setStyle(ButtonStyle.Danger);
      } else if (isPicked) {
        button.setLabel("💎").setStyle(ButtonStyle.Success);
      } else {
        button.setLabel("⬜");
      }

      row.addComponents(button);
    }

    rows.push(row);
  }

  return rows;
}

function buildMinesEmbed(game, statusText) {
  return {
    color: 0x225f4e,
    title: "💣 Mines",
    description:
      `${statusText}\n\n` +
      `Bet: **${formatCoins(game.bet)}**\n` +
      `Bombs: **${game.mineCount}**\n` +
      `Safe picks: **${game.picked.size}/${MINES_BOARD_SIZE - game.mineCount}**\n` +
      `Multiplier: **${minesMultiplier(game.picked.size, game.mineCount).toFixed(2)}x**\n` +
      `Cashout: **${formatCoins(game.currentWin)}**`,
    thumbnail: { url: PANEL_LOGO_URL },
    footer: { text: "Niro Market Casino • Fake coins only" }
  };
}

async function startMinesGameFromSetup(interaction, setup, mineCount) {
  const user = await getCasinoUser(setup.userId);

  if (user.balance < setup.bet) {
    pendingMinesSetups.delete(setup.id);
    await interaction.update({
      embeds: [{
        color: 0x225f4e,
        title: "💣 Mines",
        description: `Not enough coins. Your balance is **${formatCoins(user.balance)}**.`,
        thumbnail: { url: PANEL_LOGO_URL },
        footer: { text: "Niro Market Casino • Fake coins only" }
      }],
      components: []
    });
    return true;
  }

  await takeBet(setup.userId, setup.bet);

  const game = {
    id: `${Date.now()}${Math.floor(Math.random() * 10000)}`,
    userId: setup.userId,
    channelId: setup.channelId,
    bet: setup.bet,
    mineCount,
    mines: createMinesSet(mineCount),
    picked: new Set(),
    currentWin: 0
  };

  pendingMinesSetups.delete(setup.id);
  activeMinesGames.set(game.id, game);

  await interaction.update({
    embeds: [buildMinesEmbed(game, `${setup.userMention}, pick a tile. There are **${mineCount} bombs** hidden in the 5x5 board.`)],
    components: buildMinesRows(game)
  });

  setTimeout(() => activeMinesGames.delete(game.id), 10 * 60 * 1000);
  return true;
}

async function handleMinesBombsButton(interaction) {
  const [, setupId, bombRaw] = interaction.customId.split(":");
  const setup = pendingMinesSetups.get(setupId);

  if (!setup) {
    await interaction.reply({ content: "This Mines setup expired.", ephemeral: true });
    return true;
  }

  if (interaction.user.id !== setup.userId) {
    await interaction.reply({ content: "This is not your Mines setup.", ephemeral: true });
    return true;
  }

  const mineCount = Number(bombRaw);

  if (!Number.isInteger(mineCount) || mineCount < 1 || mineCount > 24) {
    await interaction.reply({ content: "Choose bombs from 1 to 24.", ephemeral: true });
    return true;
  }

  return startMinesGameFromSetup(interaction, setup, mineCount);
}

async function handleMinesButton(interaction) {
  const [type, gameId, indexRaw] = interaction.customId.split(":");
  const game = activeMinesGames.get(gameId);

  if (!game) {
    await interaction.reply({ content: "This Mines game expired.", ephemeral: true });
    return true;
  }

  if (interaction.user.id !== game.userId) {
    await interaction.reply({ content: "This is not your Mines game.", ephemeral: true });
    return true;
  }

  if (type === "minescash") {
    if (game.picked.size === 0) {
      await interaction.reply({ content: "Pick at least one safe tile before cashing out.", ephemeral: true });
      return true;
    }

    const user = await addCasinoWin(game.userId, game.currentWin, game.bet);
    activeMinesGames.delete(game.id);

    await interaction.update({
      embeds: [buildMinesEmbed(game, `✅ Cashed out **${formatCoins(game.currentWin)}**! New balance: **${formatCoins(user.balance)}**.`)],
      components: buildMinesRows(game, true)
    });
    return true;
  }

  const index = Number(indexRaw);
  if (!Number.isInteger(index) || index < 0 || index >= MINES_BOARD_SIZE) return false;

  if (game.picked.has(index)) {
    await interaction.reply({ content: "You already picked this tile.", ephemeral: true });
    return true;
  }

  if (game.mines.has(index)) {
    await addCasinoLoss(game.userId, game.bet);
    activeMinesGames.delete(game.id);

    await interaction.update({
      embeds: [buildMinesEmbed(game, `💥 Boom! You hit a bomb and lost **${formatCoins(game.bet)}**.`)],
      components: buildMinesRows(game, true, index)
    });
    return true;
  }

  game.picked.add(index);
  game.currentWin = Math.floor(game.bet * minesMultiplier(game.picked.size, game.mineCount));

  if (game.picked.size >= MINES_BOARD_SIZE - game.mineCount) {
    const user = await addCasinoWin(game.userId, game.currentWin, game.bet);
    activeMinesGames.delete(game.id);

    await interaction.update({
      embeds: [buildMinesEmbed(game, `💎 Perfect run! You won **${formatCoins(game.currentWin)}**. New balance: **${formatCoins(user.balance)}**.`)],
      components: buildMinesRows(game, true)
    });
    return true;
  }

  await interaction.update({
    embeds: [buildMinesEmbed(game, "💎 Safe pick! Continue or cash out by pressing the Cashout button below.")],
    components: buildMinesRows(game)
  });
  return true;
}

// ===== CARDS =====
const SUITS = ["♠️", "♥️", "♦️", "♣️"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function drawCard() {
  const suit = SUITS[Math.floor(Math.random() * SUITS.length)];
  const rank = RANKS[Math.floor(Math.random() * RANKS.length)];
  const color = suit === "♥️" || suit === "♦️" ? "red" : "black";

  let value = Number(rank);
  if (rank === "A") value = 11;
  if (["J", "Q", "K"].includes(rank)) value = 10;

  return { rank, suit, color, value };
}

function cardText(card) {
  return `${card.rank}${card.suit}`;
}

// ===== BLACKJACK =====
function blackjackValue(hand) {
  let total = hand.reduce((sum, card) => sum + card.value, 0);
  let aces = hand.filter((card) => card.rank === "A").length;

  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }

  return total;
}

function blackjackHandText(hand) {
  return hand.map(cardText).join(" ");
}

function buildCasinoEmbed(title, description) {
  const embed = {
    color: 0x225f4e,
    title,
    description,
    footer: { text: "Niro Market" }
  };

  if (PANEL_LOGO_URL) {
    embed.thumbnail = { url: PANEL_LOGO_URL };
  }

  return embed;
}

function buildBlackjackEmbed(game, statusText = "Choose **Hit** or **Stand**.", revealDealer = false) {
  const playerValue = blackjackValue(game.playerHand);
  const dealerVisible = revealDealer
    ? blackjackHandText(game.dealerHand)
    : `${cardText(game.dealerHand[0])} + Secret Hand`;
  const dealerValue = revealDealer ? blackjackValue(game.dealerHand) : `${game.dealerHand[0].value} + ?`;

  return buildCasinoEmbed(
    "🃏 Blackjack",
    `${statusText}\n\n` +
    `🧑 **Your Hand:** ${blackjackHandText(game.playerHand)} **(Total: ${playerValue})**\n` +
    `🔥 **Dealer:** ${dealerVisible} **(Total: ${dealerValue})**\n` +
    `💰 **Bet:** ${formatCoins(game.bet)}`
  );
}

function buildBlackjackRows(game, ended = false) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`bjhit:${game.id}`)
        .setLabel("Hit")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(ended),
      new ButtonBuilder()
        .setCustomId(`bjstand:${game.id}`)
        .setLabel("Stand")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(ended)
    )
  ];
}

async function startBlackjack(message, bet) {
  await takeBet(message.author.id, bet);

  const game = {
    id: `${Date.now()}${Math.floor(Math.random() * 10000)}`,
    userId: message.author.id,
    channelId: message.channel.id,
    bet,
    playerHand: [drawCard(), drawCard()],
    dealerHand: [drawCard(), drawCard()]
  };

  activeBlackjackGames.set(game.id, game);
  setTimeout(() => activeBlackjackGames.delete(game.id), 10 * 60 * 1000);

  if (blackjackValue(game.playerHand) === 21) {
    const winAmount = Math.floor(bet * 2.5);
    const newUser = await addCasinoWin(message.author.id, winAmount, bet);
    activeBlackjackGames.delete(game.id);
    await message.reply({
      embeds: [
        buildCasinoEmbed(
          "🃏 Blackjack!",
          `🧑 **Your Hand:** ${blackjackHandText(game.playerHand)} **(Total: 21)**\n` +
          `✅ **You won:** ${formatCoins(winAmount)}\n` +
          `💰 **New Balance:** ${formatCoins(newUser.balance)}`
        )
      ]
    });
    return;
  }

  await message.reply({
    content: "",
    embeds: [buildBlackjackEmbed(game)],
    components: buildBlackjackRows(game)
  });
}

async function handleBlackjackButton(interaction) {
  const [type, gameId] = interaction.customId.split(":");
  const game = activeBlackjackGames.get(gameId);

  if (!game) {
    await interaction.reply({ content: "This blackjack game expired.", ephemeral: true });
    return true;
  }

  if (interaction.user.id !== game.userId) {
    await interaction.reply({ content: "This is not your blackjack game.", ephemeral: true });
    return true;
  }

  if (type === "bjhit") {
    game.playerHand.push(drawCard());
    const value = blackjackValue(game.playerHand);

    if (value > 21) {
      await addCasinoLoss(game.userId, game.bet);
      activeBlackjackGames.delete(game.id);
      await interaction.update({
        content: "",
        embeds: [
          buildCasinoEmbed(
            "💥 Blackjack Bust",
            `🧑 **Your Hand:** ${blackjackHandText(game.playerHand)} **(Total: ${value})**\n` +
            `❌ **You lost:** ${formatCoins(game.bet)}`
          )
        ],
        components: buildBlackjackRows(game, true)
      });
      return true;
    }

    await interaction.update({
      content: "",
      embeds: [buildBlackjackEmbed(game)],
      components: buildBlackjackRows(game)
    });
    return true;
  }

  if (type === "bjstand") {
    while (blackjackValue(game.dealerHand) < 17) {
      game.dealerHand.push(drawCard());
    }

    const playerValue = blackjackValue(game.playerHand);
    const dealerValue = blackjackValue(game.dealerHand);
    let resultText = "";

    if (dealerValue > 21 || playerValue > dealerValue) {
      const winAmount = game.bet * 2;
      const user = await addCasinoWin(game.userId, winAmount, game.bet);
      resultText = `✅ You won **${formatCoins(winAmount)}**!\nNew balance: **${formatCoins(user.balance)}**.`;
    } else if (playerValue === dealerValue) {
      const user = await addCasinoPush(game.userId, game.bet);
      resultText = `🤝 Push! Your bet was returned.\nNew balance: **${formatCoins(user.balance)}**.`;
    } else {
      await addCasinoLoss(game.userId, game.bet);
      resultText = `❌ You lost **${formatCoins(game.bet)}**.`;
    }

    activeBlackjackGames.delete(game.id);
    await interaction.update({
      content: "",
      embeds: [
        buildCasinoEmbed(
          "🃏 Blackjack Result",
          `🧑 **Your Hand:** ${blackjackHandText(game.playerHand)} **(Total: ${playerValue})**\n` +
          `🔥 **Dealer:** ${blackjackHandText(game.dealerHand)} **(Total: ${dealerValue})**\n\n` +
          resultText
        )
      ],
      components: buildBlackjackRows(game, true)
    });
    return true;
  }

  return false;
}

// ===== HI-LO =====
function hiloMultiplier(roundsWon) {
  const table = [1, 1.45, 2.05, 2.85, 3.9, 5.3, 7.1, 9.5, 12.5, 16.5, 22];
  return table[Math.min(roundsWon, table.length - 1)];
}

function getRankPower(card) {
  if (card.rank === "A") return 14;
  if (card.rank === "K") return 13;
  if (card.rank === "Q") return 12;
  if (card.rank === "J") return 11;
  return Number(card.rank);
}

function buildHiLoEmbed(game, statusText = "Choose one button: **Higher**, **Lower**, **Red**, or **Black**.") {
  return buildCasinoEmbed(
    "🔼🔽 Hi-Lo",
    `${statusText}\n\n` +
    `🃏 **Current Card:** ${cardText(game.currentCard)}\n` +
    `🏆 **Rounds Won:** ${game.roundsWon}\n` +
    `✨ **Multiplier:** ${hiloMultiplier(game.roundsWon).toFixed(2)}x\n` +
    `💸 **Cashout:** ${formatCoins(Math.floor(game.bet * hiloMultiplier(game.roundsWon)))}\n` +
    `💰 **Bet:** ${formatCoins(game.bet)}`
  );
}

function buildHiLoRows(game, ended = false) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`hilo:higher:${game.id}`)
        .setLabel("Higher")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(ended),
      new ButtonBuilder()
        .setCustomId(`hilo:lower:${game.id}`)
        .setLabel("Lower")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(ended),
      new ButtonBuilder()
        .setCustomId(`hilo:red:${game.id}`)
        .setLabel("Red")
        .setStyle(ButtonStyle.Danger)
        .setDisabled(ended),
      new ButtonBuilder()
        .setCustomId(`hilo:black:${game.id}`)
        .setLabel("Black")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(ended)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`hilocash:${game.id}`)
        .setLabel(`Cashout ${formatCoins(Math.floor(game.bet * hiloMultiplier(game.roundsWon)))}`)
        .setStyle(ButtonStyle.Success)
        .setDisabled(ended || game.roundsWon <= 0)
    )
  ];
}

async function startHiLo(message, bet) {
  await takeBet(message.author.id, bet);

  const game = {
    id: `${Date.now()}${Math.floor(Math.random() * 10000)}`,
    userId: message.author.id,
    channelId: message.channel.id,
    bet,
    currentCard: drawCard(),
    roundsWon: 0
  };

  activeHiLoGames.set(game.id, game);
  setTimeout(() => activeHiLoGames.delete(game.id), 10 * 60 * 1000);

  await message.reply({
    content: "",
    embeds: [buildHiLoEmbed(game)],
    components: buildHiLoRows(game)
  });
}

async function handleHiLoButton(interaction) {
  const parts = interaction.customId.split(":");
  const type = parts[0];

  let guess;
  let gameId;

  if (type === "hilo") {
    guess = parts[1];
    gameId = parts[2];
  } else {
    gameId = parts[1];
  }

  const game = activeHiLoGames.get(gameId);

  if (!game) {
    await interaction.reply({ content: "This Hi-Lo game expired.", ephemeral: true });
    return true;
  }

  if (interaction.user.id !== game.userId) {
    await interaction.reply({ content: "This is not your Hi-Lo game.", ephemeral: true });
    return true;
  }

  if (type === "hilocash") {
    if (game.roundsWon <= 0) {
      await interaction.reply({ content: "You need at least 1 correct guess before cashing out.", ephemeral: true });
      return true;
    }

    const winAmount = Math.floor(game.bet * hiloMultiplier(game.roundsWon));
    const user = await addCasinoWin(game.userId, winAmount, game.bet);
    activeHiLoGames.delete(game.id);

    await interaction.update({
      content: "",
      embeds: [
        buildCasinoEmbed(
          "✅ Hi-Lo Cashout",
          `💸 **Cashed out:** ${formatCoins(winAmount)}\n` +
          `💰 **New Balance:** ${formatCoins(user.balance)}`
        )
      ],
      components: buildHiLoRows(game, true)
    });
    return true;
  }

  const oldCard = game.currentCard;
  const newCard = drawCard();
  const oldPower = getRankPower(oldCard);
  const newPower = getRankPower(newCard);

  let correct = false;
  if (guess === "higher") correct = newPower > oldPower;
  if (guess === "lower") correct = newPower < oldPower;
  if (guess === "red") correct = newCard.color === "red";
  if (guess === "black") correct = newCard.color === "black";

  if ((guess === "higher" || guess === "lower") && newPower === oldPower) {
    game.currentCard = newCard;

    await interaction.update({
      content: "",
      embeds: [
        buildHiLoEmbed(
          game,
          `⚖️ **Even!**\n🃏 Previous: **${cardText(oldCard)}** → New: **${cardText(newCard)}**\nNo win, no loss. Pick again.`
        )
      ],
      components: buildHiLoRows(game)
    });

    return true;
  }

  if (!correct) {
    await addCasinoLoss(game.userId, game.bet);
    activeHiLoGames.delete(game.id);

    await interaction.update({
      content: "",
      embeds: [
        buildCasinoEmbed(
          "❌ Hi-Lo Lost",
          `🃏 **Previous Card:** ${cardText(oldCard)}\n` +
          `🎴 **New Card:** ${cardText(newCard)} (${newCard.color})\n` +
          `🎯 **Your Guess:** ${guess}\n` +
          `❌ **You lost:** ${formatCoins(game.bet)}`
        )
      ],
      components: buildHiLoRows(game, true)
    });
    return true;
  }

  game.currentCard = newCard;
  game.roundsWon += 1;

  if (game.roundsWon >= 10) {
    const winAmount = Math.floor(game.bet * hiloMultiplier(game.roundsWon));
    const user = await addCasinoWin(game.userId, winAmount, game.bet);
    activeHiLoGames.delete(game.id);

    await interaction.update({
      content: "",
      embeds: [
        buildCasinoEmbed(
          "🔥 Max Hi-Lo Win!",
          `🃏 **Previous Card:** ${cardText(oldCard)}\n` +
          `🎴 **New Card:** ${cardText(newCard)} (${newCard.color})\n` +
          `✅ **You won:** ${formatCoins(winAmount)}\n` +
          `💰 **New Balance:** ${formatCoins(user.balance)}`
        )
      ],
      components: buildHiLoRows(game, true)
    });
    return true;
  }

  await interaction.update({
    content: "",
    embeds: [
      buildHiLoEmbed(
        game,
        `✅ **Correct!**\n🃏 Previous: **${cardText(oldCard)}** → New: **${cardText(newCard)}** (${newCard.color})`
      )
    ],
    components: buildHiLoRows(game)
  });
  return true;
}

// ===== CASINO MESSAGE HANDLER =====
async function handleCasinoMessage(message) {
  if (!message.content.startsWith(CASINO_PREFIX)) return false;

  const args = message.content.slice(CASINO_PREFIX.length).trim().split(/\s+/);
  const command = (args.shift() || "").toLowerCase();

  const casinoCommands = [
    "casino",
    "chelp",
    "balance",
    "bal",
    "daily",
    "mines",
    "leaderboard",
    "lb",
    "bj",
    "blackjack",
    "hi-lo",
    "hilo",
    "add"
  ];

  if (!casinoCommands.includes(command)) return false;

  if (command === "casino" || command === "chelp") {
    await message.reply(
      "🎰 **Casino Commands**\n\n" +
      "`!balance` - see your coins\n" +
      "`!daily` - claim daily coins (20 or 40 with bonus role)\n" +
      "`!leaderboard` - richest players\n\n" +
      "🎮 **Games**\n" +
      "`!mines <bet>` - play Mines and choose bombs with buttons\n" +
      "`!bj <bet>` - play Blackjack with Hit / Stand buttons\n" +
      "`!hi-lo <bet>` - play Hi-Lo with Higher / Lower / Red / Black / Cashout buttons\n\n" +
      `Minimum bet: **${formatCoins(CASINO_MIN_BET)}**`
    );
    return true;
  }

  if (command === "add") {
    const subcommand = String(args[0] || "").toLowerCase();

    if (subcommand !== "coins") {
      await message.reply("Usage: `!add coins @user <amount>`");
      return true;
    }

    if (!message.guild) {
      await message.reply("This command can only be used in a server.");
      return true;
    }

    const member = await message.guild.members.fetch(message.author.id);
    if (!member.roles.cache.has(ROLE_PANEL_MANAGER_ROLE_ID)) {
      await message.reply("❌ You do not have permission to use this command.");
      return true;
    }

    const targetUser = message.mentions.users.first();
    const amount = Math.floor(Number(args[2]));

    if (!targetUser || !Number.isFinite(amount) || amount <= 0) {
      await message.reply("Usage: `!add coins @user <amount>`");
      return true;
    }

    const updatedUser = await addCoinsToUser(targetUser.id, amount);
    await message.reply(
      `✅ Added **${formatCoins(amount)}** to ${targetUser}.\nNew balance: **${formatCoins(updatedUser.balance)}**.`
    );
    return true;
  }

  if (command === "balance" || command === "bal") {
    const user = await getCasinoUser(message.author.id);
    await message.reply(`💰 ${message.author}, you have **${formatCoins(user.balance)}**.`);
    return true;
  }

// --- DEPOSIT COMMAND ---
  if (command === "deposit") {
    try {
      const response = await fetch('https://api.nowpayments.io/v1/invoice', {
        method: 'POST',
        headers: { 
          'x-api-key': process.env.NP_API_KEY, 
          'Content-Type': 'application/json' 
        },
        body: JSON.stringify({
          price_amount: 5,
          price_currency: "eur",
          order_id: `${message.author.id}_${Date.now()}`,
          ipn_callback_url: `${process.env.DOMAIN}/payment/webhook`,
          success_url: "https://discord.com/channels/" + message.guild.id,
          cancel_url: "https://discord.com/channels/" + message.guild.id
        })
      });

      const data = await response.json();
      if (data.invoice_url) {
        await message.reply(`💳 **Κατάθεση Crypto**\nΠάτα εδώ για πληρωμή: ${data.invoice_url}\n\n*1€ = 1000 coins. Η πίστωση γίνεται αυτόματα!*`);
      } else {
        await message.reply("❌ Σφάλμα: Ελέγξτε τις ρυθμίσεις API στο Railway.");
      }
    } catch (err) {
      console.error("DEPOSIT ERROR:", err);
      await message.reply("❌ Υπηρεσία προσωρινά μη διαθέσιμη.");
    }
    return true;
  }

  // --- WITHDRAW COMMAND ---
 if (command === "withdraw") {
    const amountEuro = parseFloat(args[0]);
    if (isNaN(amountEuro) || amountEuro < 3) {
      return message.reply("❌ Ελάχιστη ανάληψη: **3€**. Χρήση: `!withdraw 5`.");
    }
    const coinsToSub = amountEuro * 1000;
    const user = await getCasinoUser(message.author.id);
    if (user.balance < coinsToSub) {
      return message.reply(`❌ Δεν έχεις αρκετά coins (χρειάζεσαι ${coinsToSub}).`);
    }

    // Αφαίρεση από τη βάση
    await casinoUsersCollection.updateOne({ userId: message.author.id }, { $inc: { balance: -coinsToSub } });
    
    // Ειδοποίηση Admins
    try {
      const logChannel = await client.channels.fetch(SALES_LOG_CHANNEL_ID);
      if (logChannel) {
        await logChannel.send(`🚨 **ΑΙΤΗΜΑ ΑΝΑΛΗΨΗΣ**\nΧρήστης: <@${message.author.id}>\nΠοσό: ${amountEuro}€ (${coinsToSub.toLocaleString()} coins)`);
      }
    } catch (e) { console.error("Log error:", e); }

    await message.reply("✅ Το αίτημα στάλθηκε. Τα coins αφαιρέθηκαν από το balance σου.");
    return true;
  }

  if (command === "daily") {
    const user = await getCasinoUser(message.author.id);
    const now = Date.now();
    const cooldown = 24 * 60 * 60 * 1000;

    if (now - user.lastDaily < cooldown) {
      const remaining = cooldown - (now - user.lastDaily);
      const hours = Math.floor(remaining / (60 * 60 * 1000));
      const minutes = Math.ceil((remaining % (60 * 60 * 1000)) / (60 * 1000));
      await message.reply(`⏳ You already claimed daily. Try again in **${hours}h ${minutes}m**.`);
      return true;
    }

    let dailyAmount = CASINO_DAILY_AMOUNT;

    if (message.guild) {
      const member = await message.guild.members.fetch(message.author.id);
      if (member.roles.cache.has(DAILY_BONUS_ROLE_ID)) {
        dailyAmount = CASINO_DAILY_BONUS_ROLE_AMOUNT;
      }
    }

    await casinoUsersCollection.updateOne(
      { userId: message.author.id },
      {
        $inc: { balance: dailyAmount },
        $set: { lastDaily: now }
      },
      { upsert: true }
    );

    const updatedUser = await getCasinoUser(message.author.id);
    await message.reply(`✅ Daily claimed: **${formatCoins(dailyAmount)}**. New balance: **${formatCoins(updatedUser.balance)}**.`);
    return true;
  }

  if (command === "leaderboard" || command === "lb") {
    const top = await casinoUsersCollection
      .find({})
      .sort({ balance: -1 })
      .limit(10)
      .toArray();

    if (!top.length) {
      await message.reply("No casino players yet.");
      return true;
    }

    await message.reply(
      `🏆 **Casino Leaderboard**\n` +
      top.map((u, i) => `${i + 1}. <@${u.userId}> — **${formatCoins(u.balance || 0)}**`).join("\n")
    );
    return true;
  }

  if (command === "mines") {
    const betCheck = await validateBet(message, args[0], "mines");

    if (!betCheck.ok) {
      await message.reply(betCheck.error);
      return true;
    }

    if (hasActiveGame(message.author.id, message.channel.id)) {
      await message.reply("You already have an active casino game in this channel. Finish it first.");
      return true;
    }

    const bombArg = Math.floor(Number(args[1]));

    if (Number.isInteger(bombArg) && bombArg >= 1 && bombArg <= 24) {
      const { bet } = betCheck;
      await takeBet(message.author.id, bet);

      const game = {
        id: `${Date.now()}${Math.floor(Math.random() * 10000)}`,
        userId: message.author.id,
        channelId: message.channel.id,
        bet,
        mineCount: bombArg,
        mines: createMinesSet(bombArg),
        picked: new Set(),
        currentWin: 0
      };

      activeMinesGames.set(game.id, game);

      await message.reply({
        embeds: [buildMinesEmbed(game, `${message.author}, pick a tile. There are **${bombArg} bombs** hidden in the 5x5 board.`)],
        components: buildMinesRows(game)
      });

      setTimeout(() => activeMinesGames.delete(game.id), 10 * 60 * 1000);
      return true;
    }

    if (args[1] && (!Number.isInteger(bombArg) || bombArg < 1 || bombArg > 24)) {
      await message.reply("Bombs must be from **1** to **24**. Example: `!mines 100 5`");
      return true;
    }

    const setup = {
      id: `${Date.now()}${Math.floor(Math.random() * 10000)}`,
      userId: message.author.id,
      userMention: `${message.author}`,
      channelId: message.channel.id,
      bet: betCheck.bet
    };

    pendingMinesSetups.set(setup.id, setup);

    await message.reply({
      embeds: [buildMinesBombEmbed(setup)],
      components: buildMinesBombRows(setup)
    });

    setTimeout(() => pendingMinesSetups.delete(setup.id), 5 * 60 * 1000);
    return true;
  }

  if (command === "bj" || command === "blackjack") {
    const betCheck = await validateBet(message, args[0], "bj");

    if (!betCheck.ok) {
      await message.reply(betCheck.error);
      return true;
    }

    if (hasActiveGame(message.author.id, message.channel.id)) {
      await message.reply("You already have an active casino game in this channel. Finish it first.");
      return true;
    }

    await startBlackjack(message, betCheck.bet);
    return true;
  }

  if (command === "hi-lo" || command === "hilo") {
    const betCheck = await validateBet(message, args[0], "hi-lo");

    if (!betCheck.ok) {
      await message.reply(betCheck.error);
      return true;
    }

    if (hasActiveGame(message.author.id, message.channel.id)) {
      await message.reply("You already have an active casino game in this channel. Finish it first.");
      return true;
    }

    await startHiLo(message, betCheck.bet);
    return true;
  }

  return false;
}

// ===== READY =====
client.once("ready", async () => {
  console.log("BOT READY");

  checkEnv();

  try {
    await connectMongo();
  } catch (err) {
    console.error("MONGODB CONNECT ERROR:", err.message);
    process.exit(1);
  }

  try {
    await registerCommands();
  } catch (err) {
    console.error("COMMAND REGISTER ERROR:", err.message);
  }

  try {
    await updateStats();
    setInterval(updateStats, UPDATE_INTERVAL_MS);
  } catch (err) {
    console.error("UPDATE STATS ERROR:", err.message);
  }
});

// ===== AUTO REACT ON USER MESSAGES =====
client.on("messageCreate", async (message) => {
  try {
    if (!message.guild) return;
    if (message.guild.id !== GUILD_ID) return;
    if (message.author.bot) return;

    const handledCasino = await handleCasinoMessage(message);
    if (handledCasino) return;

    if (message.channel.id !== AUTO_REACT_CHANNEL_ID) return;

    const emoji = message.guild.emojis.cache.get(AUTO_REACT_EMOJI_ID);
    if (!emoji) return;

    await message.react(emoji);
  } catch (err) {
    console.error("AUTO REACT ERROR:", err);
  }
});

// ===== INTERACTIONS =====
client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "setuproles") {
        const member = await interaction.guild.members.fetch(interaction.user.id);

        if (!member.roles.cache.has(ROLE_PANEL_MANAGER_ROLE_ID)) {
          await interaction.reply({
            content: "❌ You do not have permission to use this command.",
            ephemeral: true
          });
          return;
        }

        await interaction.deferReply({ ephemeral: true });

        await interaction.channel.send({
          embeds: [buildRolePanelEmbed()],
          components: buildButtons()
        });

        await interaction.editReply({
          content: "✅ Role panel sent."
        });
      }

      if (interaction.commandName === "tiktokpost") {
        const member = await interaction.guild.members.fetch(interaction.user.id);

        if (!member.roles.cache.has(ROLE_PANEL_MANAGER_ROLE_ID)) {
          await interaction.reply({
            content: "❌ You do not have permission to use this command.",
            ephemeral: true
          });
          return;
        }

        const videoUrl =
          interaction.options.getString("link") || TIKTOK_PROFILE_URL;
        const caption =
          interaction.options.getString("caption") || "";

        await interaction.deferReply({ ephemeral: true });

        await sendTikTokNotification({ videoUrl, caption });

        await interaction.editReply({
          content: "✅ TikTok notification sent."
        });

        return;
      }

      return;
    }

    if (interaction.isButton()) {
      if (
        interaction.customId.startsWith("bjhit:") ||
        interaction.customId.startsWith("bjstand:")
      ) {
        await handleBlackjackButton(interaction);
        return;
      }

      if (
        interaction.customId.startsWith("hilo:") ||
        interaction.customId.startsWith("hilocash:")
      ) {
        await handleHiLoButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("minesbombs:")) {
        await handleMinesBombsButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("mines:") || interaction.customId.startsWith("minescash:")) {
        await handleMinesButton(interaction);
        return;
      }

      if (interaction.customId === "social") {
        await toggleMemberRole(interaction, SOCIAL_ROLE_ID, "Social");
        return;
      }

      if (interaction.customId === "stock") {
        await toggleMemberRole(interaction, STOCK_ROLE_ID, "Stock");
        return;
      }

      if (interaction.customId === "announcement") {
        await toggleMemberRole(interaction, ANNOUNCEMENT_ROLE_ID, "Announcement");
        return;
      }
    }
  } catch (err) {
    console.error("INTERACTION ERROR:", err);

    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: "Something went wrong.",
        ephemeral: true
      }).catch(() => {});
    }
  }
});

// ===== JOIN TAG =====
client.on("guildMemberAdd", async (member) => {
  try {
    if (member.guild.id !== GUILD_ID) return;

    const channel = await member.guild.channels.fetch(WELCOME_CHANNEL_ID);
    if (!channel) return;

    if (
      channel.type !== ChannelType.GuildText &&
      channel.type !== ChannelType.GuildAnnouncement
    ) {
      return;
    }

    const msg = await channel.send(`${member}`);

    setTimeout(() => {
      msg.delete().catch(() => {});
    }, DELETE_WELCOME_AFTER_MS);
  } catch (err) {
    console.error("JOIN TAG ERROR:", err);
  }
});

// ===== EXPRESS =====
app.get("/", (req, res) => {
  res.send("Bot running");
});

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

app.post("/notify/tiktok", async (req, res) => {
  try {
    const secret = req.headers["x-tiktok-secret"];

    if (secret !== TIKTOK_WEBHOOK_SECRET) {
      return res.status(401).json({ ok: false, error: "Unauthorized" });
    }

    const videoUrl = req.body?.videoUrl || TIKTOK_PROFILE_URL;
    const caption = req.body?.caption || "";

    await sendTikTokNotification({ videoUrl, caption });

    res.json({ ok: true });
  } catch (err) {
    console.error("TIKTOK WEBHOOK ERROR:", err);
    res.status(500).json({
      ok: false,
      error: "Failed to send TikTok notification"
    });
  }
});

app.post("/payment/webhook", async (req, res) => {
  try {
    const { payment_status, price_amount, order_id } = req.body;
    if (payment_status === 'finished' || payment_status === 'confirmed') {
      const userId = order_id.split('_')[0];
      const coinsToAdd = Math.floor(price_amount * 1000);

      // Πίστωση στη βάση
      await casinoUsersCollection.updateOne(
        { userId: userId },
        { $inc: { balance: coinsToAdd } },
        { upsert: true }
      );

      // Ειδοποίηση στο Log Channel
      try {
        const logChannel = await client.channels.fetch(CASINO_LOG_CHANNEL_ID);
        if (logChannel) {
          await logChannel.send(`💰 **Νέα Κατάθεση!**\nΧρήστης: <@${userId}>\nΠοσό: **${coinsToAdd.toLocaleString()} coins** (${price_amount}€)`);
        }
      } catch (logErr) { console.error("Webhook Discord Log Error:", logErr); }

      console.log(`✅ Πιστώθηκαν ${coinsToAdd} στον ${userId}`);
    }
    res.status(200).send("OK");
  } catch (err) {
    console.error("WEBHOOK ERROR:", err);
    res.status(500).send("Error");
  }
});

app.listen(process.env.PORT || 3000, () => {
  console.log("WEB SERVER RUNNING");
});

// ===== LOGIN =====
console.log("ABOUT TO LOGIN");

client.login(DISCORD_TOKEN)
  .then(() => {
    console.log("LOGIN CALLED");
  })
  .catch((err) => {
    console.error("LOGIN ERROR:", err);
  });
