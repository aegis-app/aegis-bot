// ==========================================
// 🧪 /subscribe の種別サブコマンド化のテスト
// ==========================================
import assert from "node:assert/strict";
import { mkdtempSync, rmSync} from "node:fs";
import { tmpdir} from "node:os";
import { join} from "node:path";
import test from "node:test";
import {
ApplicationCommandOptionType,
ChannelType,
PermissionFlagsBits,
type ChatInputCommandInteraction,
} from "discord.js";
import {
SUBSCRIBE_GROUPS,
commandDefinitions,
handleInteraction,
type CommandContext,
} from "../src/commands.js";
import { kindEnabled, SubscriptionStore} from "../src/store.js";
import { NOTIFY_KINDS} from "../src/store.js";

// ------------------------------------------
// 📌 定義構造のテスト
// ------------------------------------------
interface OptionJson {
name: string;
type: number;
required?: boolean;
choices?: { name: string; value: unknown}[];
options?: OptionJson[];
}

function subscribeJson(): OptionJson & { options?: OptionJson[]} {
const json = commandDefinitions.map((c) => c.toJSON());
const cmd = json.find((c) => c.name === "subscribe");
assert.ok(cmd);
return cmd as unknown as OptionJson & { options?: OptionJson[]};
}

test("/subscribe 定義: 5グループ＋list サブコマンドで、全19種別がちょうど1回ずつ現れる", () => {
const cmd = subscribeJson();
const top = cmd.options?? [];
// 📌 Discord の上限（25件/階層）に収まる
assert.ok(top.length <= 25);
const groups = top.filter((o) => o.type === ApplicationCommandOptionType.SubcommandGroup);
const plains = top.filter((o) => o.type === ApplicationCommandOptionType.Subcommand);
assert.deepEqual(
groups.map((g) => g.name),
SUBSCRIBE_GROUPS.map((g) => g.name),
);
assert.deepEqual(
plains.map((o) => o.name),
["list"],
);
const seen: string[] = [];
for (const group of groups) {
const subs = group.options?? [];
assert.ok(subs.length <= 25, `グループ ${group.name} のサブコマンド数`);
assert.ok(
subs.every((s) => s.type === ApplicationCommandOptionType.Subcommand),
`グループ ${group.name} の中身はサブコマンドだけ`,
);
seen.push(...subs.map((s) => s.name));
}
assert.equal(seen.length, NOTIFY_KINDS.length);
assert.deepEqual(new Set(seen), new Set(NOTIFY_KINDS as readonly string[]));
// 📌 グループ定義（SUBSCRIBE_GROUPS）と JSON が一致する
for (const def of SUBSCRIBE_GROUPS) {
const group = groups.find((g) => g.name === def.name);
assert.deepEqual(
(group?.options?? []).map((s) => s.name),
def.kinds,
);
}
});

test("/subscribe 定義: 種別サブコマンドは enabled（boolean）を持ち、min_scale は quake だけ", () => {
const cmd = subscribeJson();
const groups = (cmd.options?? []).filter(
(o) => o.type === ApplicationCommandOptionType.SubcommandGroup,
);
for (const group of groups) {
for (const sub of group.options?? []) {
const enabled = (sub.options?? []).find((o) => o.name === "enabled");
assert.ok(enabled, `${sub.name} に enabled がある`);
assert.equal(enabled.type, ApplicationCommandOptionType.Boolean);
// 📌 省略時は ON として解決するため required にはしない
assert.notEqual(enabled.required, true);
const minScale = (sub.options?? []).find((o) => o.name === "min_scale");
if (sub.name === "quake") {
assert.ok(minScale);
assert.equal(minScale.type, ApplicationCommandOptionType.Integer);
assert.deepEqual(
(minScale.choices?? []).map((c) => c.value),
[10, 20, 30, 40, 45, 50, 55, 60, 70],
);
assert.ok((minScale.choices?? []).length <= 25);
} else {
assert.equal(minScale, undefined, `${sub.name} に min_scale は無い`);
}
}
}
const list = (cmd.options?? []).find((o) => o.name === "list");
assert.deepEqual(list?.options?? [], []);
});

// ------------------------------------------
// 📌 ハンドラのテスト
// ------------------------------------------
interface FakeSpec {
commandName?: string;
group?: string | null;
subcommand: string;
enabled?: boolean | null;
minScale?: number | null;
canManage?: boolean;
channelType?: ChannelType;
}

interface ReplyPayload {
content?: string;
ephemeral?: boolean;
}

function fakeInteraction(spec: FakeSpec): {
interaction: ChatInputCommandInteraction;
replies: ReplyPayload[];
} {
const replies: ReplyPayload[] = [];
const interaction = {
commandName: spec.commandName ?? "subscribe",
guildId: "g1",
channelId: "c1",
channel: { type: spec.channelType?? ChannelType.GuildText},
memberPermissions: {
has: (flag: bigint) =>
(spec.canManage?? true) && flag === PermissionFlagsBits.ManageChannels,
},
options: {
getSubcommandGroup: () => spec.group?? null,
getSubcommand: () => spec.subcommand,
getBoolean: (name: string) => (name === "enabled"? (spec.enabled?? null): null),
getInteger: (name: string) => (name === "min_scale"? (spec.minScale?? null): null),
},
reply: async (payload: ReplyPayload | string) => {
replies.push(typeof payload === "string" ? { content: payload } : payload);
},
};
return { interaction: interaction as unknown as ChatInputCommandInteraction, replies};
}

function makeCtx(store: SubscriptionStore): CommandContext {
return {
store,
a2s: {} as CommandContext["a2s"],
getMaster: () => ({ index: []}) as unknown as ReturnType<CommandContext["getMaster"]>,
startedAt: Date.now(),
getActiveCounts: () => ({ warning: 0, sediment: 0, heat: 0}),
sender: { send: async () => ({ id: "m1"})} as unknown as CommandContext["sender"],
};
}

function withStore(fn: (store: SubscriptionStore) => Promise<void>): () => Promise<void> {
return async () => {
const dir = mkdtempSync(join(tmpdir(), "aegis-subscribe-"));
try {
const store = new SubscriptionStore(join(dir, "subscriptions.json"));
store.load();
await fn(store);
} finally {
rmSync(dir, { recursive: true, force: true});
}
};
}

test(
"ハンドラ: 1種別の切り替えは他の種別と最小震度に触れない",
withStore(async (store) => {
store.upsert({
guildId: "g1",
channelId: "c1",
minScale: 40,
notifyKinds: { quake: true},
});
const { interaction, replies} = fakeInteraction({
group: "weather",
subcommand: "warning",
enabled: false,
});
await handleInteraction(interaction, makeCtx(store));
const sub = store.get("c1");
assert.ok(sub);
assert.equal(sub.notifyKinds.warning, false);
assert.equal(sub.notifyKinds.quake, true);
assert.equal(sub.minScale, 40);
assert.equal(kindEnabled(sub, "tsunami"), true);
assert.equal(replies.length, 1);
assert.equal(replies[0].ephemeral, true);
assert.ok(replies[0].content?.includes("Weather warnings is now OFF."));
}),
);

test(
"ハンドラ: 未購読チャンネルでの切り替えは購読を作成し、他種別は既定 ON のまま",
withStore(async (store) => {
const { interaction, replies} = fakeInteraction({
group: "infrastructure",
subcommand: "power-outage",
enabled: false,
});
await handleInteraction(interaction, makeCtx(store));
const sub = store.get("c1");
assert.ok(sub);
assert.deepEqual(sub.notifyKinds, { "power-outage": false});
assert.equal(kindEnabled(sub, "quake"), true);
assert.equal(sub.minScale, 30);
assert.equal(replies[0].ephemeral, true);
assert.ok(replies[0].content?.includes("Subscribed this channel to disaster alerts (Power outage information: OFF)."));
}),
);

test(
"ハンドラ: quake の min_scale だけの指定は最小震度を更新し、地震情報を ON にする",
withStore(async (store) => {
store.upsert({ guildId: "g1", channelId: "c1", notifyKinds: { quake: false}});
const { interaction} = fakeInteraction({
group: "earthquake",
subcommand: "quake",
minScale: 50,
});
await handleInteraction(interaction, makeCtx(store));
const sub = store.get("c1");
assert.ok(sub);
assert.equal(sub.minScale, 50);
// 📌 enabled 省略時は ON（min_scale の指定は有効化を含意する）
assert.equal(sub.notifyKinds.quake, true);
}),
);

test(
"ハンドラ: quake で enabled=false を明示すれば min_scale は更新しても OFF のまま",
withStore(async (store) => {
const { interaction} = fakeInteraction({
group: "earthquake",
subcommand: "quake",
enabled: false,
minScale: 50,
});
await handleInteraction(interaction, makeCtx(store));
const sub = store.get("c1");
assert.ok(sub);
assert.equal(sub.notifyKinds.quake, false);
assert.equal(sub.minScale, 50);
}),
);

test(
"ハンドラ: quake 以外のサブコマンドでは min_scale を読まない",
withStore(async (store) => {
store.upsert({ guildId: "g1", channelId: "c1", minScale: 40});
const { interaction} = fakeInteraction({
group: "tsunami",
subcommand: "tsunami",
enabled: true,
minScale: 70,
});
await handleInteraction(interaction, makeCtx(store));
assert.equal(store.get("c1")?.minScale, 40);
}),
);

test(
"ハンドラ: list はストアの状態（種別ごとの ON/OFF と最小震度）を ephemeral で返す",
withStore(async (store) => {
store.upsert({
guildId: "g1",
channelId: "c1",
minScale: 50,
notifyKinds: { warning: false, river: true},
});
const { interaction, replies} = fakeInteraction({ subcommand: "list"});
await handleInteraction(interaction, makeCtx(store));
assert.equal(replies.length, 1);
assert.equal(replies[0].ephemeral, true);
const content = replies[0].content?? "";
assert.ok(content.includes("Weather warnings: OFF"));
assert.ok(content.includes("River observations: ON"));
assert.ok(content.includes("Earthquake information: ON"));
assert.ok(content.includes("Minimum quake intensity: 5+"));
for (const group of SUBSCRIBE_GROUPS) {
assert.ok(content.includes(`[${group.label}]`), `${group.label} heading`);
}
}),
);

test(
"ハンドラ: list は未購読チャンネルでは開始方法を案内する",
withStore(async (store) => {
const { interaction, replies} = fakeInteraction({ subcommand: "list"});
await handleInteraction(interaction, makeCtx(store));
assert.equal(replies[0].ephemeral, true);
assert.ok(replies[0].content?.includes("This channel is not subscribed."));
}),
);

test(
"ハンドラ: 権限が無ければ種別サブコマンドも list も拒否し、ストアは変わらない",
withStore(async (store) => {
for (const spec of [
{ group: "earthquake", subcommand: "quake", enabled: true},
{ subcommand: "list"},
] as FakeSpec[]) {
const { interaction, replies} = fakeInteraction({...spec, canManage: false});
await handleInteraction(interaction, makeCtx(store));
assert.equal(replies.length, 1);
assert.equal(replies[0].ephemeral, true);
assert.ok(replies[0].content?.includes("You need the Manage Channels permission to use this command."));
}
assert.equal(store.size, 0);
}),
);

test(
"ハンドラ: サーバーのテキストチャンネル以外では拒否する",
withStore(async (store) => {
const { interaction, replies} = fakeInteraction({
group: "earthquake",
subcommand: "quake",
enabled: true,
channelType: ChannelType.GuildVoice,
});
await handleInteraction(interaction, makeCtx(store));
assert.equal(replies[0].ephemeral, true);
assert.ok(replies[0].content?.includes("This command can only be used in a server text channel."));
assert.equal(store.size, 0);
}),
);

// ------------------------------------------
// 📌 英語化＋ephemeral 化のテスト（2026-12-03）
// ------------------------------------------
// 📝 日本語（ひらがな・カタカナ・漢字）の検出。設定コマンドの
// 定義ツリーには一切含まれないことを固定する
const JAPANESE_RE = /[぀-ヿ㐀-鿿]/;

function collectStrings(value: unknown, out: string[]): void {
if (typeof value === "string") {
out.push(value);
} else if (Array.isArray(value)) {
for (const v of value) collectStrings(v, out);
} else if (value !== null && typeof value === "object") {
for (const v of Object.values(value)) collectStrings(v, out);
}
}

test("定義: /subscribe と /unsubscribe のツリーに日本語が一切含まれない", () => {
const json = commandDefinitions.map((c) => c.toJSON());
for (const name of ["subscribe", "unsubscribe"]) {
const cmd = json.find((c) => c.name === name);
assert.ok(cmd, `${name} の定義がある`);
const strings: string[] = [];
collectStrings(cmd, strings);
assert.ok(strings.length > 0);
for (const s of strings) {
assert.ok(!JAPANESE_RE.test(s), `/${name} の定義に日本語が含まれる: ${s}`);
}
}
});

test("定義: グループ名は英語の候補どおり（earthquake/tsunami/weather/water/infrastructure）", () => {
assert.deepEqual(
SUBSCRIBE_GROUPS.map((g) => g.name),
["earthquake", "tsunami", "weather", "water", "infrastructure"],
);
for (const g of SUBSCRIBE_GROUPS) {
assert.ok(!JAPANESE_RE.test(g.label), `ラベルが英語: ${g.label}`);
}
});

test(
"ハンドラ: /unsubscribe は購読を削除し、応答は ephemeral かつ英語",
withStore(async (store) => {
store.upsert({ guildId: "g1", channelId: "c1", notifyKinds: { quake: true } });
const { interaction, replies } = fakeInteraction({ commandName: "unsubscribe", subcommand: "" });
await handleInteraction(interaction, makeCtx(store));
assert.equal(store.get("c1"), undefined);
assert.equal(replies.length, 1);
assert.equal(replies[0].ephemeral, true);
assert.ok(replies[0].content?.includes("Removed this channel's subscription."));
assert.ok(!JAPANESE_RE.test(replies[0].content ?? ""));
}),
);

test(
"ハンドラ: /unsubscribe は未購読でも ephemeral かつ英語で返す",
withStore(async (store) => {
const { interaction, replies } = fakeInteraction({ commandName: "unsubscribe", subcommand: "" });
await handleInteraction(interaction, makeCtx(store));
assert.equal(replies[0].ephemeral, true);
assert.ok(replies[0].content?.includes("This channel has no subscription."));
}),
);

test(
"ハンドラ: /unsubscribe も権限が無ければ ephemeral かつ英語で拒否する",
withStore(async (store) => {
store.upsert({ guildId: "g1", channelId: "c1", notifyKinds: { quake: true } });
const { interaction, replies } = fakeInteraction({ commandName: "unsubscribe", subcommand: "", canManage: false });
await handleInteraction(interaction, makeCtx(store));
assert.equal(replies[0].ephemeral, true);
assert.ok(replies[0].content?.includes("You need the Manage Channels permission to use this command."));
assert.ok(store.get("c1"));
}),
);
