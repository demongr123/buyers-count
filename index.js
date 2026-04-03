require('dotenv').config();
const { Client, GatewayIntentBits } = require('discord.js');
const axios = require('axios');

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

// 🔑 ENV VARS (Railway)
const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const CHANNEL_ID = process.env.CHANNEL_ID;
const API_URL = process.env.API_URL;

async function updateChannel() {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const channel = await guild.channels.fetch(CHANNEL_ID);

    if (!channel) {
      console.log("Channel not found");
      return;
    }

    const res = await axios.get(API_URL);
    const sold = res.data.productsSold;

    const newName = `📦 Products Sold: ${sold}`;

    if (channel.name !== newName) {
      await channel.setName(newName);
      console.log("Updated:", newName);
    } else {
      console.log("No change");
    }

  } catch (err) {
    console.error("Error:", err.message);
  }
}

client.once('ready', async () => {
  console.log(`Bot ready: ${client.user.tag}`);

  await updateChannel();

  // κάθε 5 λεπτά
  setInterval(updateChannel, 5 * 60 * 1000);
});

client.login(TOKEN);
