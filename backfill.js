// One-off: add everyone already in the watched channels to the ping group.
// Shows who would be added; pass --yes to actually update the group.
import "dotenv/config";
import { WebClient } from "@slack/web-api";

const CHANNEL_IDS = (process.env.CHANNEL_IDS ?? "C0CS9TV16P6,C0BB99JEVKP")
  .split(",")
  .map((id) => id.trim());
const USERGROUP_ID = process.env.USERGROUP_ID ?? "S0CS8JSBPTK";
const apply = process.argv.includes("--yes");

const client = new WebClient(process.env.SLACK_BOT_TOKEN);

const channelMembers = new Set();
for (const channel of CHANNEL_IDS) {
  for await (const page of client.paginate("conversations.members", { channel, limit: 200 })) {
    page.members.forEach((id) => channelMembers.add(id));
  }
}

const { users: current = [] } = await client.usergroups.users.list({ usergroup: USERGROUP_ID });
const inGroup = new Set(current);

const toAdd = [];
for (const id of channelMembers) {
  if (inGroup.has(id)) continue;
  const { user } = await client.users.info({ user: id });
  if (user.is_bot || user.deleted || id === "USLACKBOT") continue;
  toAdd.push(user);
}

console.log(`${channelMembers.size} people in channels, ${current.length} already in ${USERGROUP_ID}`);
if (toAdd.length === 0) {
  console.log("nobody to add");
  process.exit(0);
}
console.log(`${toAdd.length} to add:`);
toAdd.forEach((u) => console.log(`  ${u.id}  ${u.profile?.display_name || u.real_name || u.name}`));

if (!apply) {
  console.log("\ndry run, nothing changed. rerun with --yes to add them.");
  process.exit(0);
}

await client.usergroups.users.update({
  usergroup: USERGROUP_ID,
  users: [...current, ...toAdd.map((u) => u.id)].join(","),
});
console.log(`\nadded ${toAdd.length} people to ${USERGROUP_ID}`);
