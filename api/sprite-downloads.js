const COUNT_KEY = "gdt:sprite-downloads:v1";

const ALLOWED_SPRITES = new Set([
  "铁匠",
  "酒馆老板娘",
  "酒馆老板",
  "衙役",
  "织女",
  "私塾教书先生",
  "私塾学生",
  "染坊女工",
  "村民",
  "村庄妇人",
  "杂草",
  "木工工匠",
  "新郎官",
  "新娘",
  "拉猪",
  "当铺掌柜",
  "店小二",
  "年轻书生",
  "少林僧人",
  "小男孩",
  "小女孩",
  "富家小姐",
  "宫女",
  "官老爷",
  "官家富少",
  "女剑客",
  "大树",
  "吉祥物布偶猫",
  "医馆郎中",
  "剑客",
  "农夫",
  "丫鬟",
  "丐帮子弟",
]);

function getRedisConfig() {
  return {
    url: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN,
  };
}

async function redisCommand(command, ...args) {
  const { url, token } = getRedisConfig();
  if (!url || !token) {
    const error = new Error("下载统计服务尚未配置 Upstash Redis。");
    error.code = "STORAGE_NOT_CONFIGURED";
    throw error;
  }

  const path = [command, COUNT_KEY, ...args]
    .map((part) => encodeURIComponent(String(part)))
    .join("/");
  const response = await fetch(`${url}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });
  const payload = await response.json();

  if (!response.ok || payload.error) {
    throw new Error(payload.error || `Redis 请求失败：${response.status}`);
  }

  return payload.result;
}

function parseCounts(result) {
  const counts = {};
  if (!Array.isArray(result)) return counts;

  for (let index = 0; index < result.length; index += 2) {
    const id = result[index];
    if (!ALLOWED_SPRITES.has(id)) continue;
    counts[id] = Math.max(0, Number.parseInt(result[index + 1], 10) || 0);
  }

  return counts;
}

function sendJson(response, status, payload) {
  response.setHeader("Cache-Control", "no-store, max-age=0");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.status(status).json(payload);
}

module.exports = async function handler(request, response) {
  try {
    if (request.method === "GET") {
      const result = await redisCommand("HGETALL");
      sendJson(response, 200, { counts: parseCounts(result) });
      return;
    }

    if (request.method === "POST") {
      const id = typeof request.body?.id === "string" ? request.body.id.trim() : "";
      if (!ALLOWED_SPRITES.has(id)) {
        sendJson(response, 400, { error: "无效的素材编号。" });
        return;
      }

      const count = await redisCommand("HINCRBY", id, 1);
      sendJson(response, 200, { id, count: Math.max(0, Number(count) || 0) });
      return;
    }

    response.setHeader("Allow", "GET, POST");
    sendJson(response, 405, { error: "不支持的请求方法。" });
  } catch (error) {
    const notConfigured = error.code === "STORAGE_NOT_CONFIGURED";
    sendJson(response, notConfigured ? 503 : 500, {
      error: notConfigured ? "下载统计服务尚未配置。" : "下载统计服务暂时不可用。",
    });
  }
};
