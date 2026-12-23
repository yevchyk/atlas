const key = "atlas.first";

/** Whether the first battle has been fought, or declined, on this device. */
export const learned = {
  get(): boolean {
    try {
      return localStorage.getItem(key) !== null;
    } catch {
      return false;
    }
  },
  set(): void {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // A private window forgets: the card is simply offered once more.
    }
  },
};
