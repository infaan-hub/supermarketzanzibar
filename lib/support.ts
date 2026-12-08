// Marketplace platform support contact, used by the manager/marketmaster
// sidebar entry and the floating support button: 24/7 help with anything
// about the platform, by WhatsApp text or call at +255 711 252 758.

/** Human-readable support number. */
export const SUPPORT_PHONE_LABEL = "+255 711 252 758";

/** Dialable support number (tel: link). */
export const SUPPORT_PHONE_URL = "tel:+255711252758";

/** WhatsApp digits (country code + number, no "+" or spaces). */
export const SUPPORT_WHATSAPP_DIGITS = "255711252758";

/** Prefilled greeting sent with the WhatsApp chat. */
export const SUPPORT_WHATSAPP_MESSAGE =
  "Hello Marketplace Support, I need help with the Marketplace platform.";

/** WhatsApp chat link with the support greeting prefilled. */
export const SUPPORT_WHATSAPP_CHAT_URL = `https://wa.me/${SUPPORT_WHATSAPP_DIGITS}?text=${encodeURIComponent(
  SUPPORT_WHATSAPP_MESSAGE,
)}`;
