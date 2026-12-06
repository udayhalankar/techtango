import { accentFor, readSkin, writeSkin, SKIN_STORAGE_KEY } from "./skin";

test("the vibrant skin is the default and a saved choice is remembered", () => {
  localStorage.removeItem(SKIN_STORAGE_KEY);
  expect(readSkin()).toBe("vibrant");
  writeSkin("standard");
  expect(readSkin()).toBe("standard");
  writeSkin("neon"); // unknown skins are ignored
  expect(readSkin()).toBe("standard");
  localStorage.removeItem(SKIN_STORAGE_KEY);
});

test("an entity keeps its accent colour", () => {
  expect(accentFor("RMS")).toEqual(accentFor("RMS"));
  expect(accentFor("Overdue")).not.toEqual(accentFor("Outbox"));
  expect(accentFor("Some new module")).toHaveLength(2);
});

test("the navy skin can be chosen", () => {
  writeSkin("navy");
  expect(readSkin()).toBe("navy");
  localStorage.removeItem(SKIN_STORAGE_KEY);
});
