const {
  Client,
  GatewayIntentBits,
  ChannelType
} = require("discord.js");
const axios = require("axios");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers
  ]
});

/*
=============================
RAILWAY ENV VARIABLES
=============================

DISCORD_TOKEN=...
GUILD_ID=...
STATS_CHANNEL_ID=...
API_URL=...

(optional)
WELCOME_CHANNEL_ID=1480671767939776737
DELETE_WELCOME_AFTER_MS=3000
UPDATE_INTERVAL_MS=300000

*/

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const STATS_CHANNEL_ID = process.env.STATS_CHANNEL_ID;
const API_URL = process.env.API_URL;

const WELCOME_CHANNEL_ID =
  process.env.WELCOME_CHANNEL_ID || "1480671767939776737";

const DELETE_WELCOME_AFTER_MS = Number(
  process.env.DELETE_WELCOME_AFTER_MS || 3000
);

const UPDATE_INTERVAL_MS = Number(
  process.env.UPDATE_INTERVAL_MS || 300000
);

function checkEnv() {
  const missing = [];

  if (!DISCORD_TOKEN) missing.push("DISCORD_TOKEN");
  if (!GUILD_ID) missing.push("GUILD_ID");
  if (!STATS_CHANNEL_ID) missing.push("STATS_CHANNEL_ID");
  if (!API_URL) missing.push("API_URL");

  if (missing.length > 0) {
    console.error("Missing ENV:", missing.join(", "));
    process.exit(1);
  }
}

async function getSold() {
  const res = await axios.get(API_URL);
  if (!res.data || typeof res.data.productsSold === "undefined") {
    throw new Error("API must return { productsSold: number }");
  }
  return Number(res.data.productsSold);
}

async function updateStats() {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const channel = await guild.channels.fetch(STATS_CHANNEL_ID);

    if (!channel) {
      console.log("Stats channel not found");
      return;
    }

    const sold = await getSold();
    const newName = `📦 Products Sold: ${sold}`;

    if (channel.name !== newName) {
      await channel.setName(newName);
      console.log("Updated:", newName);
    } else {
      console.log("No change");
    }

  } catch (err) {
    console.error("Stats error:", err.message);
  }
}

client.once("ready", async () => {
  checkEnv();

  console.log(`Logged in as ${client.user.tag}`);

  await updateStats();

  setInterval(updateStats, UPDATE_INTERVAL_MS);
});

client.on("guildMemberAdd", async (member) => {
  try {
    if (member.guild.id !== GUILD_ID) return;

    const channel = await member.guild.channels.fetch(WELCOME_CHANNEL_ID);

    if (!channel) {
      console.log("Welcome channel not found");
      return;
    }

    if (
      channel.type !== ChannelType.GuildText &&
      channel.type !== ChannelType.GuildAnnouncement
    ) {
      console.log("Not a text channel");
      return;
    }

    const msg = await channel.send({
      content: `${member}`
    });

    setTimeout(async () => {
      try {
        await msg.delete();
      } catch (e) {
        console.log("Delete failed:", e.message);
      }
    }, DELETE_WELCOME_AFTER_MS);

  } catch (err) {
    console.error("Join error:", err.message);
  }
});

client.login(DISCORD_TOKEN);
