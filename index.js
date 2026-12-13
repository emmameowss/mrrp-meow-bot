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

await app.start();
console.log(`watching ${[...CHANNEL_IDS].join(", ")}, adding joiners to ${USERGROUP_ID}`);
