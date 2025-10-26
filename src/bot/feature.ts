import {
	type ApplicationCommandData,
	type GatewayIntentBits,
	type Interaction,
	type InteractionReplyOptions,
	InteractionType,
	type Message,
} from "discord.js";
import { getIdentifier as getInteractionIdentifier } from "../utils/interaction";
import { type AsyncResult, Result } from "../utils/result";
import type { DiscordBot } from "./bot";
import type { KVPool } from "./KVPool";

export abstract class DiscordFeature {
	public static readonly FeatureName: string;

	public FeatureName = DiscordFeature.FeatureName;

	public static GetRedisKey(FeatureName: string, key: string): string {
		return `${FeatureName}:${key}`;
	}

	public static AddSectionToRedisKey(key: string, section: string): string {
		return `${key}:${section}`;
	}

	private kvPool: KVPool | null = null;
	private discordBot: DiscordBot | null = null;

	public get DiscordBot(): DiscordBot {
		if (this.discordBot === null) throw new Error("DiscordBot not initialized. Did you call super.setup?");

		return this.discordBot;
	}

	public get RedisClient(): Bun.RedisClient {
		if (this.kvPool === null) throw new Error("RedisClient not initialized. Did you set NeedRedis to true?");

		return this.kvPool.getClient();
	}

	public needGatewayIntents(): GatewayIntentBits[] {
		return [];
	}

	public getFeatureDependencies(): string[] {
		return [];
	}

	public async setup(bot: DiscordBot): AsyncResult<null, Error> {
		this.kvPool = bot.redisClient;

		this.discordBot = bot;

		return Result.ok();
	}

	public async teardown(_: DiscordBot): AsyncResult<null, Error> {
		return Result.ok();
	}

	public async registerApplicationCommands(): AsyncResult<ApplicationCommandData[], Error> {
		return Result.ok([]);
	}

	public async handleInteraction(
		_interaction: Interaction,
	): AsyncResult<null | string | InteractionReplyOptions, Error> {
		return Result.ok();
	}
}

export class DiscordFeatureManager {
	private static instance: DiscordFeatureManager | null = null;
	private features: DiscordFeature[] = [];
	private interactionIdToFeatureName: Map<string, string> = new Map();

	public static getDiscordFeatureManager(): DiscordFeatureManager {
		if (DiscordFeatureManager.instance === null) {
			DiscordFeatureManager.instance = new DiscordFeatureManager();
		}

		return DiscordFeatureManager.instance;
	}

	constructor() {
		console.log("DiscordFeatureManager initialized.");
	}

	private sortFeatures() {
		this.features = this.features.sort((a, b) => {
			const aDependencies = a.getFeatureDependencies();
			const bDependencies = b.getFeatureDependencies();

			if (aDependencies.includes(b.FeatureName)) return -1;
			if (bDependencies.includes(a.FeatureName)) return 1;

			return 0;
		});
	}

	public addFeature<T extends DiscordFeature>(feature: T) {
		this.features.push(feature);
	}

	public relateInteractionToFeature(interactionId: string, featureName: string): Result<null, Error> {
		const featureIndex = this.features.findIndex((feature) => feature.FeatureName === featureName);
		if (featureIndex === -1) return Result.error(new Error(`Feature ${featureName} not found.`));

		this.interactionIdToFeatureName.set(interactionId, featureName);
		return Result.ok();
	}

	public getGatewayIntentsForFeatures(): GatewayIntentBits[] {
		const intents: GatewayIntentBits[] = [];
		for (const feature of this.features) intents.push(...feature.needGatewayIntents());

		return intents;
	}

	public getFeature(featureName: string): DiscordFeature | undefined {
		return this.features.find((feature) => feature.FeatureName === featureName);
	}

	public async getApplicationCommandsForFeatures(): AsyncResult<[string, ApplicationCommandData][], Error> {
		let commands: [string, ApplicationCommandData][] = [];

		for (const feature of this.features) {
			const res = await feature.registerApplicationCommands();
			if (res.isError()) return res.changeTypes(() => []);

			commands = commands.concat(res.unwrap().map((command) => [feature.FeatureName, command]));
		}

		console.log(`Registered ${commands.length} application commands for features.`);

		return Result.ok(commands);
	}
	public async setupFeatures(bot: DiscordBot): AsyncResult<null, Error> {
		this.sortFeatures();
		for (const feature of this.features) {
			const res = await feature.setup(bot);
			if (res.isError()) return res.changeTypes();

			console.log(`Feature ${feature.FeatureName} setup successfully.`);
		}

		return Result.ok();
	}

	public async teardownFeatures(bot: DiscordBot): AsyncResult<null, Error> {
		for (const feature of this.features) {
			const res = await feature.teardown(bot);
			if (res.isError()) return res.changeTypes();

			console.log(`Feature ${feature.FeatureName} teardown successfully.`);
		}

		return Result.ok();
	}

	private buildMessageObject(message: string | InteractionReplyOptions): InteractionReplyOptions {
		return typeof message === "string" ? { content: message, flags: "Ephemeral" } : message;
	}

	public async handleInteraction(interaction: Interaction): AsyncResult<null, Error> {
		const featureName = this.interactionIdToFeatureName.get(getInteractionIdentifier(interaction));
		if (featureName === undefined) return Result.error(new Error(`Feature ${interaction.id} not found.`));

		const feature = this.features.find((feature) => feature.FeatureName === featureName);
		if (feature === undefined) return Result.error(new Error(`Feature ${interaction.id} not found.`));

		const res = await feature.handleInteraction(interaction);
		if (res.isError()) return res.changeTypes();
		const respondMessage = res.unwrap();

		if (respondMessage !== null) {
			switch (interaction.type) {
				case InteractionType.ApplicationCommand: {
					const replyRes = await Result.wrapAsync(interaction.reply(this.buildMessageObject(respondMessage)));
					if (replyRes.isError()) return replyRes.changeTypes();
					break;
				}
				case InteractionType.ApplicationCommandAutocomplete: {
					const channel = interaction.channel;
					if (channel === null) return Result.error(new Error("Channel not found."));
					if (!channel.isSendable()) return Result.error(new Error("Channel is not sendable."));
					if (channel.isDMBased()) {
						const replyRes = await Result.wrapAsync(
							channel.send({
								flags: "SuppressNotifications",
								options: { flags: "Ephemeral" },
								target: interaction.user,
								content: respondMessage as string,
							}) as Promise<Message<false>>,
						);
						if (replyRes.isError()) return replyRes.changeTypes();
						break;
					}

					const replyRes = await Result.wrapAsync(
						channel.send({
							flags: "SuppressNotifications",
							options: { flags: "Ephemeral" },
							target: interaction.user,
							content: respondMessage as string,
						}) as Promise<Message<true>>,
					);
					if (replyRes.isError()) return replyRes.changeTypes();
					break;
				}
				case InteractionType.MessageComponent: {
					const replyRes = await Result.wrapAsync(interaction.reply(this.buildMessageObject(respondMessage)));
					if (replyRes.isError()) return replyRes.changeTypes();
					break;
				}
				case InteractionType.ModalSubmit: {
					const replyRes = await Result.wrapAsync(interaction.reply(this.buildMessageObject(respondMessage)));
					if (replyRes.isError()) return replyRes.changeTypes();
					break;
				}
			}
		}

		return Result.ok();
	}
}
