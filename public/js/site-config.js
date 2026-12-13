// Site-wide settings you are expected to edit. Loaded before common.js on every page.
// Leave a value empty ("") to hide it. Nothing here is secret: it ships to the browser.
const SITE = {
  name: "PokeStrikers",
  url: "https://pokestrikers.com",       // no trailing slash
  contactEmail: "pokestrikersyt@gmail.com",

  // Social links shown in the footer. Fill in the full https:// URL for each one.
  socials: {
    youtube:   "https://www.youtube.com/@PokeStrikers",
    instagram: "",
    tiktok:    "",
    discord:   "",   // invite link, e.g. https://discord.gg/xxxx
    x:         "",   // https://x.com/yourhandle
    bluesky:   "",   // https://bsky.app/profile/yourhandle
    reddit:    "",
  },

  // Privacy-friendly analytics. Pick ONE provider, or leave provider "" to keep it off.
  //   "plausible": set plausible.domain to the domain you added in your Plausible dashboard.
  //   "umami":     set umami.websiteId (and umami.src if you self-host Umami).
  // Both are cookie-free, so no consent banner is needed.
  analytics: {
    provider: "",
    plausible: { domain: "pokestrikers.com", src: "https://plausible.io/js/script.js" },
    umami:     { websiteId: "", src: "https://cloud.umami.is/script.js" },
  },

  // Prefilled text for the share buttons on the "code claimed" screen.
  shareText: "Free Pokémon TCG Live promo codes, and I just claimed one on PokeStrikers. Grab yours:",
};
