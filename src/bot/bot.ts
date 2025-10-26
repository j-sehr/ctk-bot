import {
	type ActivityOptions,
	ActivityType,
	type BaseFetchOptions,
	type Channel,
	Client,
	type Guild,
	GuildChannel,
	type GuildMember,
	type Interaction,
	type Role,
} from "discord.js";
import { type AsyncResult, Result } from "../utils/result";
import { DiscordFeatureManager } from "./feature";
import { KVPool } from "./KVPool";

export class DiscordBot {
	public readonly client: Client;
	public readonly redisClient: KVPool;

	constructor(
		private token: string,
		public readonly guildId: string,
		redisUrl: string,
		poolSize: number,
	) {
		const manager = DiscordFeatureManager.getDiscordFeatureManager();
		const intents = manager.getGatewayIntentsForFeatures();

		this.redisClient = new KVPool(redisUrl, poolSize);

		this.client = new Client({
			intents: intents,
			presence: {
				activities: [
					{
						name: "CTK Bot",
						type: ActivityType.Watching,
						details: "CTK Servers",
					} as ActivityOptions,
				],
				status: "online",
			},
		});

		this.client.on("interactionCreate", (interaction) => this.handleInteraction(interaction));
	}

	private async handleInteraction(interaction: Interaction) {
		const interactionRes = await DiscordFeatureManager.getDiscordFeatureManager().handleInteraction(interaction);
		if (interactionRes.isError()) {
			console.error(`Error handling interaction: ${interactionRes.unwrapError()}`);
			return;
		}
	}

	async connectRedis(): AsyncResult<null, Error> {
		const connectRes = await Result.wrapAsync(this.redisClient.connect());
		if (connectRes.isError()) return connectRes.changeTypes();

		console.log("Redis pool created.");
		return Result.ok();
	}

	async connect(): AsyncResult<null, Error> {
		const loginRes = await Result.wrapAsync(this.client.login(this.token));
		return loginRes.changeTypes();
	}

	async disconnect(): AsyncResult<null, Error> {
		const manager = DiscordFeatureManager.getDiscordFeatureManager();
		const teardownRes = await manager.teardownFeatures(this);
		if (teardownRes.isError()) return teardownRes.changeTypes();

		const res = await Result.wrapAsync(this.client.destroy());
		res.changeTypes();

		this.redisClient.closePool();
		return Result.ok();
	}

	async registerApplicationCommandsForFeatures(): AsyncResult<null, Error> {
		const manager = DiscordFeatureManager.getDiscordFeatureManager();
		const commandRes = await manager.getApplicationCommandsForFeatures();
		if (commandRes.isError()) return commandRes.changeTypes();

		const guildRes = await this.fetchGuild();
		if (guildRes.isError()) return guildRes.changeTypes();
		const guild = guildRes.unwrap();
		const commands = commandRes.unwrap();

		const fetchGuildCommandsRes = await Result.wrapAsync(guild.commands.fetch());
		if (fetchGuildCommandsRes.isError()) return fetchGuildCommandsRes.changeTypes();
		const guildCommands = fetchGuildCommandsRes.unwrap();
		const commandsToDelete = guildCommands
			.filter((c) => !commands.some((command) => command[1].name === c.name))
			.map((c) => c);

		for (const commandToDelete of commandsToDelete) {
			const deleteRes = await Result.wrapAsync(guild.commands.delete(commandToDelete));
			if (deleteRes.isError()) return deleteRes.changeTypes();

			console.log(`Command ${commandToDelete.name} deleted.`);
		}

		for (const [featureName, command] of commands) {
			const application = guildCommands.find((c) => c.name === command.name);
			if (application) {
				if (application.equals(command)) {
					const relateRes = manager.relateInteractionToFeature(application.name, featureName);
					if (relateRes.isError()) return relateRes.changeTypes();

					continue;
				}

				const editRes = await Result.wrapAsync(guild.commands.edit(application.id, command));
				if (editRes.isError()) return editRes.changeTypes();

				console.log(`Command ${command.name} updated.`);
				const relateRes = manager.relateInteractionToFeature(application.name, featureName);
				if (relateRes.isError()) return relateRes.changeTypes();

				continue;
			}

			const createRes = await Result.wrapAsync(guild.commands.create(command));

			if (createRes.isError()) return createRes.changeTypes();

			console.log(`Command ${command.name} created.`);
			const relateRes = manager.relateInteractionToFeature(createRes.unwrap().name, featureName);
			if (relateRes.isError()) return relateRes.changeTypes();
		}

		return Result.ok();
	}

	async setupFeatures(): AsyncResult<null, Error> {
		const setupRes = await DiscordFeatureManager.getDiscordFeatureManager().setupFeatures(this);
		return setupRes.changeTypes();
	}

	async tearDownFeatures(): AsyncResult<null, Error> {
		const teardownRes = await DiscordFeatureManager.getDiscordFeatureManager().teardownFeatures(this);
		return teardownRes.changeTypes();
	}

	async fetchGuild(): AsyncResult<Guild, Error> {
		const guildRes = await Result.wrapAsync(this.client.guilds.fetch(this.guildId));
		if (guildRes.isError()) return guildRes.changeTypes();

		return Result.ok(guildRes.unwrap());
	}

	async fetchGuildRoles(): AsyncResult<Role[], Error> {
		const guildRes = await this.fetchGuild();
		if (guildRes.isError()) return guildRes.changeTypes();

		const getRolesRes = await Result.wrapAsync(guildRes.unwrap().roles.fetch());
		if (getRolesRes.isError()) return getRolesRes.changeTypes();

		const roles = Array.from(getRolesRes.unwrap().entries()).map((entry) => entry[1]);
		return Result.ok(roles);
	}

	async fetchGuildChannel(id: string, options?: BaseFetchOptions): AsyncResult<Channel, Error> {
		const guildRes = await this.fetchGuild();
		if (guildRes.isError()) return guildRes.changeTypes();

		const channelRes = await Result.wrapAsync(guildRes.unwrap().channels.fetch(id, options));
		if (channelRes.isError()) return channelRes.changeTypes();

		const channel = channelRes.unwrap();
		if (channel instanceof GuildChannel === false) {
			return Result.error(new Error("Channel not found"));
		}

		return Result.ok(channel);
	}

	async fetchGuildMember(id: string): AsyncResult<GuildMember, Error> {
		const guildRes = await this.fetchGuild();
		if (guildRes.isError()) return guildRes.changeTypes();

		const memberRes = await Result.wrapAsync(guildRes.unwrap().members.fetch(id));
		if (memberRes.isError()) return memberRes.changeTypes();

		return Result.ok(memberRes.unwrap());
	}
}
