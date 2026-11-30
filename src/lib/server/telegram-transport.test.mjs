import {test} from "node:test";
import assert from "node:assert/strict";

process.env.TELEGRAM_BOT_TOKEN = "000:test";
process.env.PORTAL_BASE_URL = "https://dj3.top";
const {sendMessage, runWithMenuEdit, syncBotCommands} = await import("./telegram.ts");

function fakeTelegram(fail = {}) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const method = String(url).split("/").pop();
    const body = JSON.parse(options.body);
    calls.push({method, body});
    if (fail[method]) return {ok: false, json: async () => ({ok: false, description: fail[method]})};
    return {ok: true, json: async () => ({ok: true, result: {message_id: 99}})};
  };
  return {calls, restore: () => { globalThis.fetch = original; }};
}

test("menu edit: the first reply to a button edits that message, later ones are new", async () => {
  const tg = fakeTelegram();
  try {
    await runWithMenuEdit(7, 41, async () => {
      await sendMessage(7, "القائمة", {replyMarkup: {inline_keyboard: [[{text: "x", callback_data: "stu:ann"}]]}});
      await sendMessage(7, "رسالة ثانية");
    });
    await sendMessage(7, "خارج الضغطة");
    assert.deepEqual(tg.calls.map(c => c.method), ["editMessageText", "sendMessage", "sendMessage"]);
    assert.equal(tg.calls[0].body.message_id, 41);
    assert.equal(tg.calls[0].body.chat_id, 7);
  } finally { tg.restore(); }
});

test("menu edit: falls back to a new message when the edit fails, and never edits another chat", async () => {
  const tg = fakeTelegram({editMessageText: "Bad Request: message can't be edited"});
  try {
    await runWithMenuEdit(7, 41, () => sendMessage(7, "قائمة"));
    await runWithMenuEdit(7, 41, () => sendMessage(8, "شخص ثاني"));
    assert.deepEqual(tg.calls.map(c => [c.method, c.body.chat_id]), [["editMessageText", 7], ["sendMessage", 7], ["sendMessage", 8]]);
  } finally { tg.restore(); }
});

test("menu edit: an unchanged message is treated as success", async () => {
  const tg = fakeTelegram({editMessageText: "Bad Request: message is not modified"});
  try {
    const result = await runWithMenuEdit(7, 41, () => sendMessage(7, "نفس النص"));
    assert.equal(result.ok, true);
    assert.deepEqual(tg.calls.map(c => c.method), ["editMessageText"]);
  } finally { tg.restore(); }
});

test("bot commands sync keeps the Mini App menu button pointing at the portal", async () => {
  const tg = fakeTelegram();
  try {
    assert.equal(await syncBotCommands(), true);
    const menu = tg.calls.find(c => c.method === "setChatMenuButton");
    assert.deepEqual(menu.body.menu_button, {type: "web_app", text: "البوابة", web_app: {url: "https://dj3.top"}});
  } finally { tg.restore(); }
});
