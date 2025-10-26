/** biome-ignore-all lint/complexity/noStaticOnlyClass: Function Collection */
export class DiscordBotEnv {
	static readonly DISCORD_TOKEN = "DISCORD_TOKEN";
	static readonly DISCORD_GUILD_ID = "DISCORD_GUILD_ID";

	static getDiscordToken(): string {
		return Bun.env[DiscordBotEnv.DISCORD_TOKEN] as string;
	}

	static getDiscordGuildId(): string {
		return Bun.env[DiscordBotEnv.DISCORD_GUILD_ID] as string;
	}

	static hasRequiredEnvVars(): boolean {
		return Bun.env[DiscordBotEnv.DISCORD_TOKEN] !== undefined && Bun.env[DiscordBotEnv.DISCORD_GUILD_ID] !== undefined;
	}
}

export class RedisEnv {
	static readonly REDIS_URL = "REDIS_URL";
	static readonly REDIS_POOL_SIZE = "REDIS_POOL_SIZE";

	static getRedisUrl(): string {
		return Bun.env[RedisEnv.REDIS_URL] as string;
	}

	static getRedisPoolSize(): number {
		return Number(Bun.env[RedisEnv.REDIS_POOL_SIZE] ?? 1);
	}

	static hasRequiredEnvVars(): boolean {
		return Bun.env[RedisEnv.REDIS_URL] !== undefined;
	}
}
