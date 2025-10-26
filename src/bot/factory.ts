/** biome-ignore-all lint/complexity/noStaticOnlyClass: > */
import { DiscordBotEnv, RedisEnv } from "../env";
import type { AsyncResult } from "../utils/result";
import { Result } from "../utils/result";
import { DiscordBot } from "./bot";

export class DiscordBotFactory {
	private static Bot: DiscordBot | null = null;

	static async createBotOrGetInstance(): AsyncResult<DiscordBot, Error> {
		if (DiscordBotFactory.Bot !== null) {
			return Result.ok(DiscordBotFactory.Bot);
		}

		if (!DiscordBotEnv.hasRequiredEnvVars()) {
			return Result.error(new Error("Missing required environment variables"));
		}

		if (!RedisEnv.hasRequiredEnvVars()) {
			return Result.error(new Error("Missing required environment variables"));
		}

		DiscordBotFactory.Bot = new DiscordBot(
			DiscordBotEnv.getDiscordToken(),
			DiscordBotEnv.getDiscordGuildId(),
			RedisEnv.getRedisUrl(),
			RedisEnv.getRedisPoolSize(),
		);

		return Result.ok<DiscordBot>(DiscordBotFactory.Bot);
	}
}
