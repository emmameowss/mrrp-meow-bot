import "dotenv/config";
import bolt from "@slack/bolt";

const { App } = bolt;

const CHANNEL_IDS = new Set(
  (process.env.CHANNEL_IDS ?? "C0CS9TV16P6,C0BB99JEVKP").split(",").map((id) => id.trim()),
);
const USERGROUP_ID = process.env.USERGROUP_ID ?? "S0CS8JSBPTK";

const app = new App({
  token: process.env.SLACK_BOT_TOKEN,
  appToken: process.env.SLACK_APP_TOKEN,
  socketMode: true,
});

// usergroups.users.update replaces the whole member list, so two joins
// handled at the same time could overwrite each other. Run them one at a time.
let queue = Promise.resolve();

async function addToGroup(client, userId, logger) {
  const { users = [] } = await client.usergroups.users.list({
    usergroup: USERGROUP_ID,
  });

  if (users.includes(userId)) {
    logger.info(`${userId} is already in ${USERGROUP_ID}`);
    return;
  }

  await client.usergroups.users.update({
    usergroup: USERGROUP_ID,
    users: [...users, userId].join(","),
  });
  logger.info(`added ${userId} to ${USERGROUP_ID}`);
}

app.event("member_joined_channel", async ({ event, client, context, logger }) => {
  if (!CHANNEL_IDS.has(event.channel)) return;
  if (event.user === context.botUserId) return;

  queue = queue
    .then(() => addToGroup(client, event.user, logger))
    .catch((err) => logger.error(`failed to add ${event.user}:`, err.data ?? err));

  try {
    await client.chat.postMessage({
      channel: event.channel,
      text: event.inviter
        ? `hi <@${event.user}>! :neocat_comfy_happy: (someone invited them)`
        : `hi <@${event.user}>! :neocat_comfy_happy: (they just joined)`,
    });
  } catch (err) {
    logger.error(`failed to welcome ${event.user}:`, err.data ?? err);
  }
});

// Stretched spellings count too: meeeow, mrrrrp, nyaaa, purrrr.
const CAT_NOISE = /\b(m+e+o+w+|m+e+w+|m+i+a+o*u*w*|m+r+o+w+|m+r{2,}p*|m+r+p+|n+y+a+n*|p+u+r{2,}|p+r{2,})\b/i;

app.message(CAT_NOISE, async ({ message, client, logger }) => {
  if (message.subtype || message.bot_id) return;

  try {
    await client.reactions.add({
      channel: message.channel,
      timestamp: message.ts,
      name: "neocat_pat",
    });
  } catch (err) {
    if (err.data?.error !== "already_reacted") {
      logger.error(`failed to react to ${message.ts}:`, err.data ?? err);
    }
  }
});

const GROUP_MENTION = /<!subteam\^[A-Z0-9]+/;
const THREAD_EMOJI = /:thread:|🧵/;

// Thread parent ts -> whether it pinged a group, so each thread is only looked up once.
const groupPingThreads = new Map();
// `${thread_ts}:${user}` pairs already warned, so people only hear it once per thread.
const warned = new Set();

app.message(async ({ message, client, logger }) => {
  if (message.subtype || message.bot_id) return;
  const text = message.text ?? "";
  const isReply = message.thread_ts && message.thread_ts !== message.ts;

  try {
    if (!isReply) {
      if (!GROUP_MENTION.test(text)) return;
      groupPingThreads.set(message.ts, true);

      // Give people somewhere to reply that doesn't notify the whole group again.
      if (THREAD_EMOJI.test(text)) {
        await client.chat.postMessage({
          channel: message.channel,
          text: ":thread: thread here so the ping group doesn't get pinged again!",
        });
      }
      return;
    }

    let pinged = groupPingThreads.get(message.thread_ts);
    if (pinged === undefined) {
      const { messages = [] } = await client.conversations.replies({
        channel: message.channel,
        ts: message.thread_ts,
        limit: 1,
      });
      pinged = GROUP_MENTION.test(messages[0]?.text ?? "");
      groupPingThreads.set(message.thread_ts, pinged);
    }

    const key = `${message.thread_ts}:${message.user}`;
    if (!pinged || warned.has(key)) return;
    warned.add(key);

    await client.chat.postEphemeral({
      channel: message.channel,
      user: message.user,
      thread_ts: message.thread_ts,
      text: "psst, the message above pinged a ping group, so replies in this thread notify everyone in it. maybe reply in the channel instead :neocat_pat:",
    });
  } catch (err) {
    logger.error(`failed to handle group ping in ${message.ts}:`, err.data ?? err);
  }
});

await app.start();
console.log(`watching ${[...CHANNEL_IDS].join(", ")}, adding joiners to ${USERGROUP_ID}`);
