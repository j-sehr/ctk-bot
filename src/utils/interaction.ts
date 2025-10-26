import { type Interaction, InteractionType } from "discord.js";

export function getIdentifier(interaction: Interaction): string {
	switch (interaction.type) {
		case InteractionType.ApplicationCommand:
			return interaction.commandName;
		case InteractionType.MessageComponent:
			return interaction.customId;
		case InteractionType.ModalSubmit:
			return interaction.customId;
		case InteractionType.ApplicationCommandAutocomplete:
			return interaction.commandName;
	}
}
