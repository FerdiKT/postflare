import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Runs the hook without a DOM: effects are collected on "render" and their cleanups called by hand, in any order.
const effects = vi.hoisted(() => [] as (() => () => void)[]);
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => () => void) => void effects.push(effect),
}));

// Not a literal import: the test tsconfig has no DOM types or JSX.
const dialog = "../src/components/ui/Dialog.tsx";
const { useOverlay } = (await import(/* @vite-ignore */ dialog)) as {
  useOverlay: (open: boolean, onClose: () => void, panel: { current: null }) => void;
};

const style = { overflow: "" };

/** Opens an overlay and returns the function that closes it. */
function open(): () => void {
  useOverlay(true, () => {}, { current: null });
  return effects.pop()!();
}

beforeEach(() => {
  style.overflow = "";
  vi.stubGlobal("document", { body: { style }, activeElement: null, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => void vi.unstubAllGlobals());

it("locks page scrolling until the last overlay closes", () => {
  const closeOuter = open();
  const closeInner = open();
  expect(style.overflow).toBe("hidden");
  closeInner();
  expect(style.overflow).toBe("hidden");
  closeOuter();
  expect(style.overflow).toBe("");
});

it("restores page scrolling when the outer overlay closes first (discarding a post)", () => {
  const closeComposer = open();
  const closeConfirm = open();
  closeComposer();
  expect(style.overflow).toBe("hidden");
  closeConfirm();
  expect(style.overflow).toBe("");
});
