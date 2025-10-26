/** biome-ignore-all lint/correctness/noUnusedPrivateClassMembers:  Development feature */
import {
	type ApplicationCommandData,
	ApplicationCommandOptionType,
	ApplicationCommandType,
	CategoryChannel,
	ChannelType,
	type ChatInputCommandInteraction,
	GatewayIntentBits,
	GuildMember,
	type Interaction,
	type InteractionReplyOptions,
	type Message,
	type OverwriteResolvable,
	OverwriteType,
	PermissionFlagsBits,
	type Role,
	TextChannel,
	VoiceChannel,
	type VoiceState,
} from "discord.js";
import type { DiscordBot } from "../bot/bot";
import { DiscordFeature, DiscordFeatureManager } from "../bot/feature";
import { type AsyncResult, Result } from "../utils/result";

const JOIN_VOICE_CHANNEL_NAME = "Temporary Voice Channel";
const RULES_TEXT_CHANNEL_NAME = "Rules";

interface InteractionHandlerParams {
	interaction: ChatInputCommandInteraction;
	member: GuildMember;
	voiceState: VoiceState;
	voiceChannel: VoiceChannel | null;
}

class VoiceChannelFeature extends DiscordFeature {
	static override FeatureName = "VoiceChannel";

	override FeatureName = VoiceChannelFeature.FeatureName;

	private static readonly REDIS_KEY_CATEGORY_CHANNEL_ID = VoiceChannelFeature.GetRedisKey(
		VoiceChannelFeature.FeatureName,
		"CATEGORY_CHANNEL_ID",
	);

	private static readonly REDIS_KEY_JOIN_VOICE_CHANNEL_ID = VoiceChannelFeature.GetRedisKey(
		VoiceChannelFeature.FeatureName,
		"JOIN_VOICE_CHANNEL_ID",
	);

	private static readonly REDIS_KEY_RULES_TEXT_CHANNEL_ID = VoiceChannelFeature.GetRedisKey(
		VoiceChannelFeature.FeatureName,
		"RULES_TEXT_CHANNEL_ID",
	);

	private static readonly REDIS_KEY_VOICE_OWNER_ID = VoiceChannelFeature.GetRedisKey(
		VoiceChannelFeature.FeatureName,
		"VOICE_OWNER_ID",
	);

	override needGatewayIntents(): GatewayIntentBits[] {
		return [GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMembers];
	}

	override async registerApplicationCommands(): AsyncResult<ApplicationCommandData[], Error> {
		return Result.ok<ApplicationCommandData[]>([
			{
				name: "init-temporary-voice-system",
				type: ApplicationCommandType.ChatInput,
				description: "Initialize temporary features for the voice channel",
				options: [
					{
						name: "channel",
						type: ApplicationCommandOptionType.Channel,
						description: "The category channel to use",
						required: true,
						channelTypes: [ChannelType.GuildCategory],
					},
				],
			},
			{
				name: "deinit-temporary-voice-system",
				type: ApplicationCommandType.ChatInput,
				description: "Deinitialize temporary features for the voice channel",
				options: [
					{
						name: "delete-every-channel",
						description: "Delete every channel in the category. If not set, only the created channels",
						type: ApplicationCommandOptionType.Boolean,
						required: true,
					},
					{
						name: "delete-category",
						description: "Delete the category channel. If not set, only the created channels",
						type: ApplicationCommandOptionType.Boolean,
						required: true,
					},
				],
			},
			{
				name: "lock-voice-channel",
				type: ApplicationCommandType.ChatInput,
				description: "Lockdown the voice channel",
			},
			{
				name: "unlock-voice-channel",
				type: ApplicationCommandType.ChatInput,
				description: "Unlock the voice channel",
			},
			{
				name: "rename-voice-channel",
				type: ApplicationCommandType.ChatInput,
				description: "Rename the voice channel",
				options: [
					{
						name: "new-name",
						type: ApplicationCommandOptionType.String,
						description: "The new name for the voice channel",
						required: true,
						minLength: 1,
						maxLength: 100,
					},
				],
			},
			{
				name: "kick-user-from-voice-channel",
				type: ApplicationCommandType.ChatInput,
				description: "Kick a user from the voice channel",
				options: [
					{
						name: "user",
						type: ApplicationCommandOptionType.User,
						description: "The user to kick from the voice channel",
						required: true,
					},
				],
			},
			{
				name: "block-user-from-voice-channel",
				type: ApplicationCommandType.ChatInput,
				description: "Block a user from the voice channel",
				options: [
					{
						name: "user",
						type: ApplicationCommandOptionType.User,
						description: "The user to block from the voice channel",
						required: true,
					},
				],
			},
			{
				name: "unblock-user-from-voice-channel",
				type: ApplicationCommandType.ChatInput,
				description: "Unblock a user from the voice channel",
				options: [
					{
						name: "user",
						type: ApplicationCommandOptionType.User,
						description: "The user to unblock from the voice channel",
						required: true,
					},
				],
			},
			{
				name: "set-voice-channel-limit",
				type: ApplicationCommandType.ChatInput,
				description: "Set the user limit for the voice channel",
				options: [
					{
						name: "limit",
						type: ApplicationCommandOptionType.Integer,
						minValue: 0,
						maxValue: 99,
						description: "The new user limit for the voice channel",
						required: true,
					},
				],
			},
			{
				name: "set-voice-channel-owner",
				type: ApplicationCommandType.ChatInput,
				description: "Set the owner for the voice channel",
				options: [
					{
						name: "user",
						type: ApplicationCommandOptionType.User,
						description: "The user to set as the owner for the voice channel",
						required: true,
					},
				],
			},
			{
				name: "invite-user-to-voice-channel",
				type: ApplicationCommandType.ChatInput,
				description: "Invite a user to the voice channel",
				options: [
					{
						name: "user",
						type: ApplicationCommandOptionType.User,
						description: "The user to invite to the voice channel",
						required: true,
					},
				],
			},
			{
				name: "cancel-user-invite",
				type: ApplicationCommandType.ChatInput,
				description: "Cancel the invite for a user to the voice channel",
				options: [
					{
						name: "user",
						type: ApplicationCommandOptionType.User,
						description: "The user to cancel the invite for",
						required: true,
					},
				],
			},
			{
				name: "cancel-all-user-invites",
				type: ApplicationCommandType.ChatInput,
				description: "Cancel all invites for users to the voice channel",
			},
		]);
	}

	override async setup(bot: DiscordBot): AsyncResult<null, Error> {
		const res = await super.setup(bot);
		if (res.isError()) return res.changeTypes();

		bot.client.on("voiceStateUpdate", async (oldState, newState) => {
			if (oldState.channelId === newState.channelId) return;

			const isInitializedRes = await this.isInitialized();
			if (isInitializedRes.isError()) return isInitializedRes.changeTypes();
			if (!isInitializedRes.unwrap()) return;

			const handleJoinState = await this.handleNewVoiceChannelStateChange(newState);
			if (handleJoinState.isError()) {
				console.error("Error handling joining voice state update:", handleJoinState.error);
			}

			const handleLeaveState = await this.handleOldVoiceStateChange(oldState);
			if (handleLeaveState.isError()) {
				console.error("Error handling leaving voice state update:", handleLeaveState.error);
			}
		});

		return Result.ok();
	}

	override async handleInteraction(
		interaction: Interaction,
	): AsyncResult<null | string | InteractionReplyOptions, Error> {
		if (!interaction.isChatInputCommand()) return Result.ok();

		switch (interaction.commandName) {
			case "init-temporary-voice-system":
				return this.handleInitTemporyVoiceChannel(interaction);
			case "deinit-temporary-voice-system":
				return this.handleDeinitTemporyVoiceChannel(interaction);
		}

		const isInitializedRes = await this.isInitialized();
		if (isInitializedRes.isError()) return isInitializedRes.changeTypes();
		if (!isInitializedRes.unwrap()) return Result.ok("Temporary voice system not initialized");

		const guildMemberRes = await this.DiscordBot.fetchGuildMember(interaction.user.id);
		if (guildMemberRes.isError()) return guildMemberRes.changeTypes();
		if (!guildMemberRes.unwrap()) return Result.ok("User not found in guild");

		const fetchVoiceStateRes = await Result.wrapAsync(guildMemberRes.unwrap().voice.fetch(true));
		if (fetchVoiceStateRes.isError()) return fetchVoiceStateRes.changeTypes();

		let voiceChannel = null;
		const memberVoiceState = fetchVoiceStateRes.unwrap();
		if (memberVoiceState.channelId) {
			const getChannelRes = await this.DiscordBot.fetchGuildChannel(memberVoiceState.channelId);
			if (getChannelRes.isError()) return getChannelRes.changeTypes();
			voiceChannel = getChannelRes.unwrap() as VoiceChannel;
		}

		const params: InteractionHandlerParams = {
			interaction,
			member: guildMemberRes.unwrap(),
			voiceState: memberVoiceState,
			voiceChannel,
		};

		const command = interaction.commandName;
		switch (command) {
			case "lock-voice-channel":
				return this.handleLockVoiceChannel(params);
			case "unlock-voice-channel":
				return this.handleUnlockVoiceChannel(params);
			case "rename-voice-channel":
				return this.handleRenameVoiceChannel(params);
			case "kick-user-from-voice-channel":
				return this.handleKickUserFromVoiceChannel(params);
			case "block-user-from-voice-channel":
				return this.handleBlockUserFromVoiceChannel(params);
			case "unblock-user-from-voice-channel":
				return this.handleUnblockUserFromVoiceChannel(params);
			case "set-voice-channel-limit":
				return this.handleSetVoiceChannelLimit(params);
			case "set-voice-channel-owner":
				return this.handleSetVoiceChannelOwner(params);
			case "invite-user-to-voice-channel":
				return this.handleInviteUserToVoiceChannel(params);
			case "cancel-user-invite":
				return this.handleCancelUserInvite(params);
			case "cancel-all-user-invites":
				return this.handleCancelAllUserInvites(params);
			default:
				return Result.ok("No Handler Found");
		}
	}

	private async isInitialized(): AsyncResult<boolean, Error> {
		const categoryChannelId = await Result.wrapAsync(
			this.RedisClient.exists(VoiceChannelFeature.REDIS_KEY_CATEGORY_CHANNEL_ID),
		);

		if (categoryChannelId.isError()) return categoryChannelId.changeTypes();

		return Result.ok(categoryChannelId.unwrap());
	}

	private async isTemporaryVoiceChannel(channelId: string): AsyncResult<boolean, Error> {
		const isInitializedRes = await this.isInitialized();
		if (isInitializedRes.isError()) return isInitializedRes.changeTypes();
		if (!isInitializedRes.unwrap()) {
			return Result.ok(false);
		}

		const channelRes = await this.DiscordBot.fetchGuildChannel(channelId);
		const joinChannelIdRes = await Result.wrapAsync(
			this.RedisClient.get(VoiceChannelFeature.REDIS_KEY_JOIN_VOICE_CHANNEL_ID),
		);
		const categoryChannelIdRes = await Result.wrapAsync(
			this.RedisClient.get(VoiceChannelFeature.REDIS_KEY_CATEGORY_CHANNEL_ID),
		);
		if (categoryChannelIdRes.isError()) return categoryChannelIdRes.changeTypes();
		if (channelRes.isError()) return channelRes.changeTypes();
		if (joinChannelIdRes.isError()) return joinChannelIdRes.changeTypes();

		const channel = channelRes.unwrap();
		const categoryChannel = categoryChannelIdRes.unwrap();

		if (channel instanceof VoiceChannel === false) {
			return Result.ok(false);
		}

		if (channel.parentId === null || channel.parentId !== categoryChannel) {
			return Result.ok(false);
		}

		if (channel.id === joinChannelIdRes.unwrap()) {
			return Result.ok(false);
		}

		return Result.ok(true);
	}

	private async isTemporaryVoiceChannelOwner(channelId: string, userId: string): AsyncResult<[boolean, string], Error> {
		const isTemporaryVoiceChannelRes = await this.isTemporaryVoiceChannel(channelId);
		if (isTemporaryVoiceChannelRes.isError()) return isTemporaryVoiceChannelRes.changeTypes();
		if (!isTemporaryVoiceChannelRes.unwrap()) {
			return Result.ok([false, "Channel is not a temporary voice channel"]);
		}

		const isOwnerRes = await this.isChannelOwner(channelId, userId);
		if (isOwnerRes.isError()) return isOwnerRes.changeTypes();

		if (!isOwnerRes.unwrap()) {
			return Result.ok([false, "User is not the owner of the voice channel"]);
		}

		return Result.ok([true, ""]);
	}

	private async createTemporaryVoiceChannel(
		userId: string,
		channelName: string,
		categoryChannelId: string,
	): AsyncResult<VoiceChannel, Error> {
		const categoryChannelRes = await this.DiscordBot.fetchGuildChannel(categoryChannelId);
		if (categoryChannelRes.isError()) return categoryChannelRes.changeTypes();
		const categoryChannel = categoryChannelRes.unwrap();

		if (categoryChannel instanceof CategoryChannel === false) {
			return Result.ok();
		}

		const permissionOverwrite = categoryChannel.permissionOverwrites.cache.values().toArray() as OverwriteResolvable[];

		permissionOverwrite.push({
			id: userId,
			type: OverwriteType.Member,
			allow: [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.ViewChannel],
		});

		const createRes = await Result.wrapAsync(
			categoryChannel.children.create({
				name: channelName,
				type: ChannelType.GuildVoice,
				permissionOverwrites: permissionOverwrite,
				reason: "Temporary Voice Channel Created",
			}),
		);
		if (createRes.isError()) return createRes.changeTypes();
		const tempChannel = createRes.unwrap();

		const setOwnerRes = await this.setTemporaryVoiceChannelOwner(tempChannel.id, userId, false);
		if (setOwnerRes.isError()) return setOwnerRes.changeTypes();

		return Result.ok(tempChannel);
	}

	private async deleteTemporaryVoiceChannel(channelId: string): AsyncResult<null, Error> {
		const channelRes = await this.DiscordBot.fetchGuildChannel(channelId);
		if (channelRes.isError()) return channelRes.changeTypes();

		if (channelRes.unwrap() instanceof VoiceChannel === false) {
			return Result.ok();
		}
		const channel = channelRes.unwrap() as VoiceChannel;

		const deleteChannelRes = await Result.wrapAsync(channel.delete("Temporary Voice Channel Deleted"));
		if (deleteChannelRes.isError()) return deleteChannelRes.changeTypes();

		const deleteOwnerKeyRes = await Result.wrapAsync(
			this.RedisClient.del(
				VoiceChannelFeature.AddSectionToRedisKey(VoiceChannelFeature.REDIS_KEY_VOICE_OWNER_ID, channel.id),
			),
		);
		if (deleteOwnerKeyRes.isError()) return deleteOwnerKeyRes.changeTypes();

		return Result.ok();
	}

	private async isChannelOwner(channelId: string, userId: string): AsyncResult<boolean, Error> {
		const channel = await Result.wrapAsync(this.DiscordBot.client.channels.fetch(channelId));
		if (channel.isError()) return channel.changeTypes();

		if (channel.unwrap() instanceof VoiceChannel === false) {
			return Result.ok(false);
		}

		const voiceChannel = channel.unwrap() as VoiceChannel;
		const ownerId = await Result.wrapAsync(
			this.RedisClient.get(
				VoiceChannelFeature.AddSectionToRedisKey(VoiceChannelFeature.REDIS_KEY_VOICE_OWNER_ID, voiceChannel.id),
			),
		);
		if (ownerId.isError()) return ownerId.changeTypes();

		return Result.ok(ownerId.unwrap() === userId);
	}

	private async setTemporaryVoiceChannelOwner(
		channelId: string,
		userId: string,
		notifyNewOwner = true,
	): AsyncResult<null, Error> {
		const setRes = await Result.wrapAsync(
			this.RedisClient.set(
				VoiceChannelFeature.AddSectionToRedisKey(VoiceChannelFeature.REDIS_KEY_VOICE_OWNER_ID, channelId),
				userId,
			),
		);
		if (setRes.isError()) return setRes.changeTypes();

		if (!notifyNewOwner) return Result.ok();
		const getChannelRes = await this.DiscordBot.fetchGuildChannel(channelId);
		if (getChannelRes.isError()) return getChannelRes.changeTypes();
		const voiceChannel = getChannelRes.unwrap();

		if (!voiceChannel.isSendable()) {
			const newOwnerRes = await this.DiscordBot.fetchGuildMember(userId);
			if (newOwnerRes.isError()) return newOwnerRes.changeTypes();
			const newOwner = newOwnerRes.unwrap();

			const createDMChannelRes = await Result.wrapAsync(newOwner.createDM(true));
			if (createDMChannelRes.isError()) return createDMChannelRes.changeTypes();

			const dmChannel = createDMChannelRes.unwrap();

			const sendRes = await Result.wrapAsync(
				dmChannel.send(`You are now the owner of the voice channel <#${voiceChannel.id}>.\n`),
			);
			if (sendRes.isError()) return sendRes.changeTypes();

			return Result.ok();
		}

		const sendRes = await Result.wrapAsync(
			voiceChannel.send(`<@${userId}> is now the owner of the voice channel <#${voiceChannel.id}>.\n`) as Promise<
				Message<true>
			>,
		);
		if (sendRes.isError()) return sendRes.changeTypes();

		return Result.ok();
	}

	private async lockVoiceChannel(channel: VoiceChannel): AsyncResult<null, Error> {
		const rolesRes = await this.DiscordBot.fetchGuildRoles();
		if (rolesRes.isError()) return rolesRes.changeTypes();

		const denyConnectOverwrite = this.createPermissionOverwrite(rolesRes.unwrap(), {
			deny: [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.ViewChannel],
			type: OverwriteType.Role,
		});

		const setLockRes = await Result.wrapAsync(
			channel.edit({
				permissionOverwrites: denyConnectOverwrite,
			}),
		);
		if (setLockRes.isError()) return setLockRes.changeTypes();

		return Result.ok();
	}

	private async unlockVoiceChannel(channel: VoiceChannel): AsyncResult<null, Error> {
		const rolesRes = await this.DiscordBot.fetchGuildRoles();
		if (rolesRes.isError()) return rolesRes.changeTypes();

		let permissions: OverwriteResolvable[] = [];
		if (channel.parentId) {
			const parentChannelRes = await this.DiscordBot.fetchGuildChannel(channel.parentId);
			if (parentChannelRes.isError()) return parentChannelRes.changeTypes();
			const parentChannel = parentChannelRes.unwrap() as CategoryChannel;
			permissions = parentChannel.permissionOverwrites.cache.values().toArray() as OverwriteResolvable[];
		}

		const bannedUserPerms = channel.permissionOverwrites.cache
			.filter((overwrite) => overwrite.type === OverwriteType.Member && overwrite.deny.has(PermissionFlagsBits.Connect))
			.values()
			.toArray() as OverwriteResolvable[];

		const editRes = await Result.wrapAsync(
			channel.edit({
				permissionOverwrites: permissions.concat(bannedUserPerms),
			}),
		);
		if (editRes.isError()) return editRes.changeTypes();

		return Result.ok();
	}

	private createPermissionOverwrite<T extends Omit<OverwriteResolvable, "id">>(
		roles: T["type"] extends OverwriteType.Role ? Role[] : GuildMember[],
		partialOverwrite: T,
	): OverwriteResolvable[] {
		const overwrites = roles.map((role) => ({
			deny: partialOverwrite.deny,
			allow: partialOverwrite.allow,
			type: partialOverwrite.type,
			id: role.id,
		}));

		return overwrites;
	}

	private async handleOldVoiceStateChange(oldState: VoiceState): AsyncResult<null, Error> {
		if (!oldState.channelId) return Result.ok();
		if (!oldState.member) {
			console.log("VoiceState member is undefined");

			return Result.ok();
		}

		const channelRes = await this.DiscordBot.fetchGuildChannel(oldState.channelId as string);
		if (channelRes.isError()) return channelRes.changeTypes();
		const channel = channelRes.unwrap();
		if (channel instanceof VoiceChannel === false) return Result.ok();

		const isTemporaryVoiceChannelRes = await this.isTemporaryVoiceChannel(channel.id);
		if (isTemporaryVoiceChannelRes.isError()) return isTemporaryVoiceChannelRes.changeTypes();
		if (!isTemporaryVoiceChannelRes.unwrap()) return Result.ok();

		const isOwnerRes = await this.isChannelOwner(channel.id, oldState.member?.id as string);
		if (isOwnerRes.isError()) return isOwnerRes.changeTypes();
		if (!isOwnerRes.unwrap()) return Result.ok();

		const voiceChannelUsers = channel.members;
		if (voiceChannelUsers.size === 0) {
			const deleteRes = await this.deleteTemporaryVoiceChannel(channel.id);
			if (deleteRes.isError()) return deleteRes.changeTypes();
			return Result.ok();
		}

		let randomUser = voiceChannelUsers.random();
		if (!randomUser) {
			randomUser = voiceChannelUsers.first() || voiceChannelUsers.last();
		}

		if (!randomUser) {
			const deleteRes = await this.deleteTemporaryVoiceChannel(channel.id);
			if (deleteRes.isError()) return deleteRes.changeTypes();
		}

		const setOwnerRes = await this.setTemporaryVoiceChannelOwner(channel.id, randomUser?.id as string);
		if (setOwnerRes.isError()) return setOwnerRes.changeTypes();

		return Result.ok();
	}

	private async handleNewVoiceChannelStateChange(voiceState: VoiceState): AsyncResult<null, Error> {
		if (!voiceState.member) {
			console.log("VoiceState member is undefined");

			return Result.ok();
		}

		const joinChannelIdRes = await Result.wrapAsync(
			this.RedisClient.get(VoiceChannelFeature.REDIS_KEY_JOIN_VOICE_CHANNEL_ID),
		);
		if (joinChannelIdRes.isError()) return joinChannelIdRes.changeTypes();
		const joinChannelId = joinChannelIdRes.unwrap();
		if (joinChannelId === null) return Result.ok();

		if (joinChannelId !== voiceState.channelId) return Result.ok();

		const categoryIdRes = await Result.wrapAsync(
			this.RedisClient.get(VoiceChannelFeature.REDIS_KEY_CATEGORY_CHANNEL_ID),
		);

		if (categoryIdRes.isError()) return categoryIdRes.changeTypes();
		const categoryId = categoryIdRes.unwrap();
		if (categoryId === null) return Result.ok();

		const tempChannelRes = await this.createTemporaryVoiceChannel(
			voiceState.member.id as string,
			`${voiceState.member.user.username}'s Channel`,
			categoryId,
		);
		if (tempChannelRes.isError()) return tempChannelRes.changeTypes();

		const setChannelRes = await Result.wrapAsync(
			voiceState.member.voice.setChannel(tempChannelRes.unwrap(), "Moved to temporary voice channel"),
		);
		if (setChannelRes.isError()) return setChannelRes.changeTypes();

		return Result.ok();
	}

	private async handleInitTemporyVoiceChannel(interaction: ChatInputCommandInteraction): AsyncResult<string, Error> {
		const channel = interaction.options.getChannel("channel");
		if (channel === null) return Result.ok("Channel not found");
		if (channel instanceof CategoryChannel === false) return Result.ok("Channel is not a category channel");

		const category = channel as CategoryChannel;
		const setRes = await Result.wrapAsync(
			this.RedisClient.set(VoiceChannelFeature.REDIS_KEY_CATEGORY_CHANNEL_ID, category.id),
		);
		if (setRes.isError()) return setRes.changeTypes();

		const categoryFetchRes = await Result.wrapAsync(category.fetch());
		if (categoryFetchRes.isError()) return categoryFetchRes.changeTypes();

		const categoryChannel = categoryFetchRes.unwrap();
		const children = categoryChannel.children.cache.filter((channel) => channel instanceof VoiceChannel);

		const deleteRes = await Result.wrapAsync(Promise.all(children.map(async (channel) => await channel.delete())));
		if (deleteRes.isError()) return deleteRes.changeTypes();

		const fetchGuildRolesRes = await this.DiscordBot.fetchGuildRoles();
		if (fetchGuildRolesRes.isError()) return fetchGuildRolesRes.changeTypes();

		const voiceRoleOverwrites = this.createPermissionOverwrite(fetchGuildRolesRes.unwrap(), {
			deny: [
				"Speak",
				"RequestToSpeak",
				"CreatePublicThreads",
				"CreatePrivateThreads",
				"SendTTSMessages",
				"SendVoiceMessages",
				"AddReactions",
			],
			type: OverwriteType.Role,
		});

		const createVoiceChannelRes = await Result.wrapAsync(
			categoryChannel.children.create({
				name: JOIN_VOICE_CHANNEL_NAME,
				type: ChannelType.GuildVoice,
				permissionOverwrites: voiceRoleOverwrites,
			}),
		);
		if (createVoiceChannelRes.isError()) return createVoiceChannelRes.changeTypes();
		const voiceChannel = createVoiceChannelRes.unwrap();

		const textRoleOverwrites = this.createPermissionOverwrite(fetchGuildRolesRes.unwrap(), {
			deny: [
				"SendMessages",
				"SendTTSMessages",
				"SendVoiceMessages",
				"AddReactions",
				"CreatePublicThreads",
				"CreatePrivateThreads",
			],
			type: OverwriteType.Role,
		});

		textRoleOverwrites.push({
			allow: "SendMessages",
			type: OverwriteType.Member,
			id: this.DiscordBot.client.user?.id ?? "",
		});

		const createTextChannelRes = await Result.wrapAsync(
			categoryChannel.children.create({
				name: RULES_TEXT_CHANNEL_NAME,
				type: ChannelType.GuildText,
				permissionOverwrites: textRoleOverwrites,
			}),
		);

		if (createTextChannelRes.isError()) return createTextChannelRes.changeTypes();

		const textChannel = createTextChannelRes.unwrap();
		const saveChannelIdsRes = await Result.wrapAsync(
			Promise.all([
				this.RedisClient.set(VoiceChannelFeature.REDIS_KEY_RULES_TEXT_CHANNEL_ID, textChannel.id),
				this.RedisClient.set(VoiceChannelFeature.REDIS_KEY_JOIN_VOICE_CHANNEL_ID, voiceChannel.id),
			]),
		);
		if (saveChannelIdsRes.isError()) return saveChannelIdsRes.changeTypes();

		return Result.ok("Temporary voice channel System initialized");
	}

	private async handleDeinitTemporyVoiceChannel(interaction: ChatInputCommandInteraction): AsyncResult<string, Error> {
		const deleteCategoryOption = interaction.options.getBoolean("delete-category");
		if (deleteCategoryOption === null) return Result.ok("Delete Category option not found");

		const deleteEveryChannelOption = interaction.options.getBoolean("delete-every-channel");
		if (deleteEveryChannelOption === null) return Result.ok("Delete Every Channel option not found");

		const categoryIdRes = await Result.wrapAsync(
			this.RedisClient.get(VoiceChannelFeature.REDIS_KEY_CATEGORY_CHANNEL_ID),
		);
		if (categoryIdRes.isError()) return categoryIdRes.changeTypes();

		const categoryId = categoryIdRes.unwrap();
		if (categoryId === null) return Result.ok("Temporary voice channel category not found");

		const categoryRes = await this.DiscordBot.fetchGuildChannel(categoryId);
		if (categoryRes.isError()) return categoryRes.changeTypes();

		const categoryChannel = categoryRes.unwrap();
		if (categoryChannel instanceof CategoryChannel === false)
			return Result.ok("Temporary voice channel category not found");

		let childrenChannels = categoryChannel.children.cache;

		if (!deleteEveryChannelOption) {
			childrenChannels = childrenChannels.filter(
				(channel) =>
					channel instanceof VoiceChannel ||
					(channel instanceof TextChannel && channel.name !== RULES_TEXT_CHANNEL_NAME),
			);
		}

		const deleteCategoryChildrenRes = await Result.wrapAsync(
			Promise.all(childrenChannels.map(async (channel) => await channel.delete())),
		);
		if (deleteCategoryChildrenRes.isError()) return deleteCategoryChildrenRes.changeTypes();

		if (deleteCategoryOption) {
			const deleteCategoryRes = await Result.wrapAsync(categoryChannel.delete());
			if (deleteCategoryRes.isError()) return deleteCategoryRes.changeTypes();
		}

		const deleteRes = await Result.wrapAsync(
			Promise.all([
				this.RedisClient.del(VoiceChannelFeature.REDIS_KEY_CATEGORY_CHANNEL_ID),
				this.RedisClient.del(VoiceChannelFeature.REDIS_KEY_RULES_TEXT_CHANNEL_ID),
				this.RedisClient.del(VoiceChannelFeature.REDIS_KEY_JOIN_VOICE_CHANNEL_ID),
			]),
		);
		if (deleteRes.isError()) return deleteRes.changeTypes();

		return Result.ok("Temporary voice channel System deinitialized");
	}

	private async handleLockVoiceChannel({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const lockRes = await this.lockVoiceChannel(voiceChannel as VoiceChannel);
		if (lockRes.isError()) return lockRes.changeTypes();

		return Result.ok("Temporary voice channel locked");
	}

	private async handleUnlockVoiceChannel({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const unlockRes = await this.unlockVoiceChannel(voiceChannel as VoiceChannel);
		if (unlockRes.isError()) return unlockRes.changeTypes();

		return Result.ok("Temporary voice channel unlocked");
	}

	private async handleRenameVoiceChannel({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const newName = interaction.options.getString("new-name");
		if (newName === null || newName.trim().length === 0)
			return Result.ok("You must provide a new name for the voice channel");

		const renameRes = await Result.wrapAsync(voiceChannel.edit({ name: newName.trim() }) as Promise<VoiceChannel>);
		if (renameRes.isError()) return renameRes.changeTypes();

		return Result.ok("Temporary voice channel renamed");
	}

	private async handleKickUserFromVoiceChannel({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const userToKickOption = interaction.options.getMember("user");
		if (!userToKickOption) return Result.ok("You must provide a user to kick");

		let memberToKick = userToKickOption as GuildMember;
		if (memberToKick instanceof GuildMember !== false) {
			const memberRes = await this.DiscordBot.fetchGuildMember(memberToKick.id);
			if (memberRes.isError()) return memberRes.changeTypes();
			memberToKick = memberRes.unwrap();
		}

		if (!memberToKick) return Result.ok("User to kick is not a member of this server");
		if (memberToKick.voice.channel?.members.has(interaction.user.id) === false)
			return Result.ok("User is not in the same voice channel");

		const kickRes = await Result.wrapAsync(memberToKick.voice.disconnect());
		if (kickRes.isError()) return kickRes.changeTypes();

		return Result.ok("User has been kicked from voice channel");
	}

	private async handleBlockUserFromVoiceChannel({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const userToBlockOption = interaction.options.getMember("user");
		if (!userToBlockOption) return Result.ok("You must provide a user to block");

		let memberToBlock = userToBlockOption as GuildMember;
		if (memberToBlock instanceof GuildMember !== false) {
			const memberRes = await this.DiscordBot.fetchGuildMember(memberToBlock.id);
			if (memberRes.isError()) return memberRes.changeTypes();
			memberToBlock = memberRes.unwrap();
		}

		if (!memberToBlock) return Result.ok("User to block is not a member of this server");
		if (memberToBlock.voice.channel?.members.has(interaction.user.id) === false)
			return Result.ok("User is not in the same voice channel");

		const createOverwrite = this.createPermissionOverwrite([memberToBlock], {
			type: OverwriteType.Member,
			deny: [PermissionFlagsBits.Connect],
		});

		const editRes = await Result.wrapAsync(
			voiceChannel.edit({
				permissionOverwrites: createOverwrite,
			}) as Promise<VoiceChannel>,
		);
		if (editRes.isError()) return editRes.changeTypes();

		const kickRes = await Result.wrapAsync(memberToBlock.voice.disconnect());
		if (kickRes.isError()) return kickRes.changeTypes();

		return Result.ok("User has been blocked from voice channel");
	}

	private async handleUnblockUserFromVoiceChannel({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const userToUnblockOption = interaction.options.getMember("user");
		if (!userToUnblockOption) return Result.ok("You must provide a user to unblock");

		let memberToUnblock = userToUnblockOption as GuildMember;
		if (memberToUnblock instanceof GuildMember !== false) {
			const memberRes = await this.DiscordBot.fetchGuildMember(memberToUnblock.id);
			if (memberRes.isError()) return memberRes.changeTypes();

			memberToUnblock = memberRes.unwrap();
		}

		if (!memberToUnblock) return Result.ok("User to unblock is not a member of this server");

		const isBlocked = voiceChannel.permissionOverwrites.cache.has(memberToUnblock.id);
		if (!isBlocked) return Result.ok("User is not blocked from voice channel");

		const editRes = await Result.wrapAsync(voiceChannel.permissionOverwrites.delete(memberToUnblock.id));
		if (editRes.isError()) return editRes.changeTypes();

		return Result.ok("User has been unblocked from voice channel");
	}

	private async handleSetVoiceChannelLimit({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const limitOption = interaction.options.getNumber("limit");
		if (!limitOption) return Result.ok("You must provide a limit");
		if (limitOption < 0) return Result.ok("Limit must be greater than 0");

		const editRes = await Result.wrapAsync(
			voiceChannel.edit({
				userLimit: limitOption,
			}) as Promise<VoiceChannel>,
		);
		if (editRes.isError()) return editRes.changeTypes();

		return Result.ok(`Voice channel limit has been set to ${limitOption}`);
	}

	private async handleSetVoiceChannelOwner({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const newOwnerOption = interaction.options.getMember("new-owner");
		if (!newOwnerOption) return Result.ok("You must provide a new owner");

		let newOwner = newOwnerOption as GuildMember;
		if (newOwner instanceof GuildMember !== false) {
			const memberRes = await this.DiscordBot.fetchGuildMember(newOwner.id);
			if (memberRes.isError()) return memberRes.changeTypes();

			newOwner = memberRes.unwrap();
		}

		if (!newOwner) return Result.ok("New owner is not a member of this server");
		if (newOwner.id === interaction.user.id) return Result.ok("You cannot set yourself as the owner");
		if (newOwner.voice.channelId !== voiceChannel.id) return Result.ok("New owner must be in the same voice channel");

		const setOwnerRes = await this.setTemporaryVoiceChannelOwner(voiceChannel.id, newOwner.id);
		if (setOwnerRes.isError()) return setOwnerRes.changeTypes();

		return Result.ok("Voice channel owner has been set");
	}

	private async handleInviteUserToVoiceChannel({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const userOption = interaction.options.getMember("user");
		if (!userOption) return Result.ok("You must provide a user to invite");

		let userToInvite = userOption as GuildMember;
		if (userToInvite instanceof GuildMember !== false) {
			const memberRes = await this.DiscordBot.fetchGuildMember(userToInvite.id);
			if (memberRes.isError()) return memberRes.changeTypes();

			userToInvite = memberRes.unwrap();
		}

		if (!userToInvite) return Result.ok("User is not part of this server");
		if (userToInvite.id === interaction.user.id) return Result.ok("You cannot invite yourself");

		if (userToInvite.voice.channelId === voiceChannel.id) return Result.ok("User is already in the voice channel");

		if (userToInvite.voice.channelId) return Result.ok("User is already in a voice channel");
		if (userToInvite.isCommunicationDisabled()) return Result.ok("User has an active timeout");
		if (userToInvite.voice.selfDeaf) return Result.ok("User deafened themself");
		if (userToInvite.presence?.status === "offline" || userToInvite.presence?.status === "dnd")
			return Result.ok("User is offline or do not want to be disturbed");

		const permissionOverwrite: OverwriteResolvable[] = voiceChannel.permissionOverwrites.cache.values().toArray();
		permissionOverwrite.push({ id: userToInvite.id, type: OverwriteType.Member, allow: ["Connect", "ViewChannel"] });

		const editChannelRes = await Result.wrapAsync(
			voiceChannel.edit({
				permissionOverwrites: permissionOverwrite,
			}) as Promise<VoiceChannel>,
		);
		if (editChannelRes.isError()) return editChannelRes.changeTypes();

		const dmRes = await Result.wrapAsync(
			userToInvite.send(`You have been invited to join the voice channel <#${voiceChannel.id}>`),
		);
		if (dmRes.isError()) return dmRes.changeTypes();

		return Result.ok("User has been invited to the voice channel");
	}

	private async handleCancelUserInvite({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const userOption = interaction.options.getMember("user");
		if (!userOption) return Result.ok("You must provide a user to invite");

		let userToCancelInvite = userOption as GuildMember;
		if (userToCancelInvite instanceof GuildMember !== false) {
			const memberRes = await this.DiscordBot.fetchGuildMember(userToCancelInvite.id);
			if (memberRes.isError()) return memberRes.changeTypes();

			userToCancelInvite = memberRes.unwrap();
		}

		if (!userToCancelInvite) return Result.ok("User is not part of this server");
		if (userToCancelInvite.id === interaction.user.id) return Result.ok("You cannot cancel your invite");

		if (!voiceChannel.permissionOverwrites) return Result.ok("Voice channel permission overwrites are not enabled");

		const perms = voiceChannel.permissionOverwrites.resolve(userToCancelInvite.id);
		if (!perms) return Result.ok("User is not invited to the voice channel");

		if (!perms.allow.has("Connect")) return Result.ok("User is not invited to the voice channel");
		if (perms.deny.has("Connect")) return Result.ok("User is blocked");

		const deleteChannelPermRes = await Result.wrapAsync(
			voiceChannel.permissionOverwrites.delete(perms.id, "Cancel Invite"),
		);
		if (deleteChannelPermRes.isError()) return deleteChannelPermRes.changeTypes();

		return Result.ok("User invite has been cancelled");
	}

	private async handleCancelAllUserInvites({
		interaction,
		voiceChannel,
	}: InteractionHandlerParams): AsyncResult<string, Error> {
		if (!voiceChannel) return Result.ok("You are not in a temporary voice channel");

		const isVoiceOwnerRes = await this.isTemporaryVoiceChannelOwner(voiceChannel.id, interaction.user.id);
		if (isVoiceOwnerRes.isError()) return isVoiceOwnerRes.changeTypes();

		const [isOwner, message] = isVoiceOwnerRes.unwrap();
		if (message) return Result.ok(message);
		if (!isOwner) return Result.ok("You are not the owner of this voice channel");

		const getChannelRes = await this.DiscordBot.fetchGuildChannel(voiceChannel.id);
		const channel = getChannelRes.unwrap() as VoiceChannel;
		const parentId = channel.parentId;
		if (!parentId) return Result.ok("Voice channel parent is not a category");

		const parentChannelRes = await this.DiscordBot.fetchGuildChannel(parentId);
		if (parentChannelRes.isError()) return parentChannelRes.changeTypes();

		const parentChannel = parentChannelRes.unwrap() as CategoryChannel;
		const parentChannelPerms = parentChannel.permissionOverwrites.cache.values().toArray() as OverwriteResolvable[];
		const userOverwritePerms = parentChannelPerms.concat(
			channel.permissionOverwrites.cache
				.filter((perm) => perm.type === OverwriteType.Member && perm.deny.has("Connect"))
				.map((perm) => perm),
		);

		const editChannelRes = await Result.wrapAsync(
			channel.edit({
				permissionOverwrites: userOverwritePerms,
			}) as Promise<VoiceChannel>,
		);
		if (editChannelRes.isError()) return editChannelRes.changeTypes();

		return Result.ok("All invites have been cancelled");
	}
}

DiscordFeatureManager.getDiscordFeatureManager().addFeature(new VoiceChannelFeature());
