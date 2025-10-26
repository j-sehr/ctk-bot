import { type AsyncResult, Result } from "../utils/result";

export class KVPool {
	private pool: Bun.RedisClient[] = [];

	public createRedisConnection(url: string): Bun.RedisClient {
		return new Bun.RedisClient(url.toString(), {
			connectionTimeout: 10000,
			autoReconnect: true,
			enableOfflineQueue: true,
			maxRetries: 4,
			enableAutoPipelining: true,
		});
	}

	constructor(
		redisUrl: string,
		private poolSize: number = 1,
	) {
		for (let i = 0; i < this.poolSize; i++) {
			this.pool.push(this.createRedisConnection(redisUrl));
		}
	}

	public async connect(): AsyncResult<void, Error> {
		const connectRes = await Result.wrapAsync(Promise.all(this.pool.map((client) => client.connect())));
		if (connectRes.isError()) return connectRes.changeTypes();

		return Result.ok(undefined);
	}

	public getClient(): Bun.RedisClient {
		const length = this.pool.length;

		const index = length === 1 ? 0 : Math.floor(Math.random() * length * 10) % length;
		const client = this.pool[index];
		if (client === undefined) {
			throw new Error("Redis client not found");
		}

		return client;
	}

	public closePool(): void {
		for (const client of this.pool) {
			client.close();
		}
	}
}
