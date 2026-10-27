// Widths next/image may resize product photos to (next.config.ts) and that warmPhotos prepares in advance.
// 128 serves the small photos (thumbnails, cart, checkout: 56–64px) on 2× screens; without it they jumped to 256.
export const imageSizes = [96, 128, 256];
export const deviceSizes = [384, 640, 828, 1200];
export const photoWidths = [...imageSizes, ...deviceSizes];
