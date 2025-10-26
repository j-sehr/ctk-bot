import { DiscordBotFactory } from "./bot/factory";
import { DiscordBotEnv, RedisEnv } from "./env";
import { type AsyncResult, Result } from "./utils/result";
import { waitUntil } from "./utils/waitUntil";

async function main(): AsyncResult<null, Error> {
	if (!DiscordBotEnv.hasRequiredEnvVars() || !RedisEnv.hasRequiredEnvVars()) {
		return Result.error(new Error("Missing required environment variables"));
	}

	const botRes = await DiscordBotFactory.createBotOrGetInstance();
	if (botRes.isError()) return botRes.changeTypes();
	const bot = botRes.unwrap();

	const redisConnectRes = await bot.connectRedis();
	if (redisConnectRes.isError()) return redisConnectRes.changeTypes();
	console.log("Redis connected.");

	const connectRes = await bot.connect();
	if (connectRes.isError()) return connectRes.changeTypes();

	const registerCommandsRes = await bot.registerApplicationCommandsForFeatures();
	if (registerCommandsRes.isError()) return registerCommandsRes.changeTypes();

	const setupFeaturesRes = await bot.setupFeatures();
	if (setupFeaturesRes.isError()) return setupFeaturesRes.changeTypes();

	console.log("Bot connected.");

	let pressed_signal = false;

	process.on("SIGINT", () => {
		pressed_signal = true;
		console.log("SIGINT signal received.");
	});

	await waitUntil(() => pressed_signal, 0, 100);

	const disconnectRes = await bot.disconnect();
	if (disconnectRes.isError()) return disconnectRes.changeTypes();

	return Result.ok();
}

Result.wrapAsync(main()).then((res) => {
	if (res.isError()) {
		console.error(res.unwrapError());
	}
});

import "./features/index";
