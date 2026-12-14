import "dotenv/config";
import bolt from "@slack/bolt";

const { App } = bolt;

const CHANNEL_IDS = new Set(
  (process.env.CHANNEL_IDS ?? "C0CS9TV16P6,C0BB99JEVKP").split(",").map((id) => id.trim()),
);
const USERGROUP_ID = process.env.USERGROUP_ID ?? "S0CS8JSBPTK";
const OWNER_ID = process.env.OWNER_ID;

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

// Files and "also send to channel" replies arrive with a subtype but are still
// normal messages; other subtypes (edits, deletes, joins) aren't.
const USER_SUBTYPES = new Set([undefined, "file_share", "thread_broadcast"]);
const isUserMessage = (message) => USER_SUBTYPES.has(message.subtype) && !message.bot_id;

// Stretched spellings count too: meeeow, mrrrrp, nyaaa, purrrr.
const CAT_NOISE = /\b(m+e+o+w+|m+e+w+|m+i+a+o*u*w*|m+r+o+w+|m+r{2,}p*|m+r+p+|n+y+a+n*|p+u+r{2,}|p+r{2,})\b/i;

app.message(async ({ message, client, logger }) => {
  if (!CHANNEL_IDS.has(message.channel)) return;
  if (!isUserMessage(message)) return;
  // Ignore mentions and links, e.g. the @mrrp-meowers handle in a group ping.
  if (!CAT_NOISE.test((message.text ?? "").replace(/<[^>]*>/g, ""))) return;
  // Don't pat the owner's own pings to the group.
  if (message.user === OWNER_ID && message.text?.includes(`<!subteam^${USERGROUP_ID}`)) return;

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

// Thread parent ts -> whether it pinged a group, so each thread is only looked up once.
const groupPingThreads = new Map();
// `${thread_ts}:${user}` pairs already warned, so people only hear it once per thread.
const warned = new Set();

app.message(async ({ message, client, logger }) => {
  if (!CHANNEL_IDS.has(message.channel)) return;
  if (!isUserMessage(message)) return;
  const text = message.text ?? "";
  const isReply = message.thread_ts && message.thread_ts !== message.ts;

  try {
    if (!isReply) {
      if (!GROUP_MENTION.test(text)) return;
      groupPingThreads.set(message.ts, true);

      // Give people somewhere to reply that doesn't notify the whole group again.
      if (text.includes(`<!subteam^${USERGROUP_ID}`)) {
        await client.chat.postMessage({
          channel: message.channel,
          text: ":thread:",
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
      text: "do not. that pings everyone in the ping group reply in the channel instead :neocat_pat:",
    });
  } catch (err) {
    logger.error(`failed to handle group ping in ${message.ts}:`, err.data ?? err);
  }
});

const JOIN_CHANNEL_ID = process.env.JOIN_CHANNEL_ID ?? "C0CS9TV16P6";

async function isMember(client, channel, userId) {
  for await (const page of client.paginate("conversations.members", { channel, limit: 200 })) {
    if (page.members.includes(userId)) return true;
  }
  return false;
}

app.command("/mrrp-join", async ({ command, ack, client, respond, logger }) => {
  await ack();

  if (!OWNER_ID) {
    await respond("join requests are broken rn");
    return;
  }

  try {
    if (await isMember(client, JOIN_CHANNEL_ID, command.user_id)) {
      await respond(`you're already in <#${JOIN_CHANNEL_ID}>!`);
      return;
    }

    await client.chat.postMessage({
      channel: OWNER_ID,
      text: `<@${command.user_id}> wants to join <#${JOIN_CHANNEL_ID}>`,
      blocks: [
        {
          type: "section",
          text: { type: "mrkdwn", text: `<@${command.user_id}> wants to join <#${JOIN_CHANNEL_ID}>` },
        },
        {
          type: "actions",
          elements: [
            { type: "button", action_id: "join_approve", style: "primary", text: { type: "plain_text", text: "approve" }, value: command.user_id },
            { type: "button", action_id: "join_deny", style: "danger", text: { type: "plain_text", text: "deny" }, value: command.user_id },
          ],
        },
      ],
    });
    await respond("sent your request! you'll get a DM once it's answered :neocat_comfy_happy:");
  } catch (err) {
    logger.error(`failed to send join request for ${command.user_id}:`, err.data ?? err);
    await respond("something went wrong sending your request, try again later");
  }
});

app.action("join_approve", async ({ ack, body, action, client, respond, logger }) => {
  await ack();
  if (body.user.id !== OWNER_ID) return;
  const userId = action.value;

  try {
    await client.conversations.invite({ channel: JOIN_CHANNEL_ID, users: userId });
  } catch (err) {
    if (err.data?.error !== "already_in_channel") {
      logger.error(`failed to invite ${userId}:`, err.data ?? err);
      await respond({ replace_original: false, text: `couldn't invite <@${userId}>: ${err.data?.error ?? err.message}` });
      return;
    }
  }

  await respond({ replace_original: true, text: `approved <@${userId}> for <#${JOIN_CHANNEL_ID}>` });
  await client.chat.postMessage({ channel: userId, text: `you've been added to <#${JOIN_CHANNEL_ID}>! :neocat_comfy_happy:` });
});

app.action("join_deny", async ({ ack, body, action, client, respond }) => {
  await ack();
  if (body.user.id !== OWNER_ID) return;
  const userId = action.value;

  await respond({ replace_original: true, text: `denied <@${userId}> for <#${JOIN_CHANNEL_ID}>` });
  await client.chat.postMessage({ channel: userId, text: `your request to join <#${JOIN_CHANNEL_ID}> wasn't approved, sorry!` });
});

await app.start();
console.log(`watching ${[...CHANNEL_IDS].join(", ")}, adding joiners to ${USERGROUP_ID}`);
