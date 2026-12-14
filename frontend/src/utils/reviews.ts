/**
 * The ready-to-send message a buyer gets with their review link. Discord markdown (**bold**,
 * *italic*) so it stands out in a DM, with the link last so it previews.
 */
export const reviewMessage = (url: string) =>
  `🎉 **Thanks for trading with Leblanc!**\n` +
  `If you have a minute, *a quick review helps a lot*.\n` +
  `⭐ **Leave a review:** ${url}`
