/**
 * BINHI-ONBOARD-001: every word the tutorial shows, in one place.
 *
 * Plain words, second person, nothing that promises behaviour BINHI does not
 * have. English only (Windows 11 English for the desktop candidate). A test asserts that the controls these strings point at
 * still exist under these names.
 *
 * One wording differs by build: the last step's export. BINHI Desktop saves to a
 * folder the person picks; the web app downloads a file through the browser.
 * `copy(true)` is the desktop wording exactly as it was before the web app had a
 * tutorial; `copy(false)` is the web wording. `strings` is the one for this build.
 */
import { isDesktopBuild } from "./platform.js";

function copy(desktop: boolean) {
  return {
    welcome: {
      headline: "Welcome to BINHI.",
      supporting: "Every great creation starts somewhere. Let's make your first design.",
      start: "Start Tutorial",
      skip: "Skip for Now",
      note: "It takes about five minutes. You can stop at any time and find it again under Help.",
    },
    completion: {
      headline: "Your first creation is ready.",
      supporting: "You've taken your first steps with BINHI. Keep creating.",
      primary: "Continue Creating",
      secondary: "Explore BINHI",
    },
    card: {
      stepOf: (n: number, total: number) => `Step ${n} of ${total}`,
      pause: "Pause tutorial",
      back: "Back",
      next: "Next",
      skipStep: "Skip this step",
      skipTutorial: "Skip tutorial",
      done: "Done",
      goToStep: "Go to tutorial step",
      takeMeThere: "Take me there",
      liveStep: (n: number, total: number, title: string) => `Step ${n} of ${total}: ${title}`,
      liveDone: (text: string) => `Done: ${text}`,
      alreadyDone: "This is already done. Press Next to continue.",
    },
    resume: {
      prompt: (n: number) => `Pick up your tutorial at step ${n}?`,
      resume: "Resume",
      startOver: "Start over",
      notNow: "Not now",
    },
    help: {
      button: "Help",
      heading: "Help",
      statusLabel: "Tutorial status",
      resume: "Resume tutorial",
      replay: "Replay tutorial",
      restart: "Restart tutorial",
      start: "Start tutorial",
      reduceTransparency: "Reduce transparency",
      shortcutsHeading: "Keyboard shortcuts",
      shortcuts: [
        ["Ctrl+S", "Save"],
        ["Ctrl+Z", "Undo"],
        ["Ctrl+Shift+Z or Ctrl+Y", "Redo"],
        ["Arrow keys", "Nudge the selected element by 1 pixel"],
        ["Shift+Arrow keys", "Nudge by 10 pixels"],
        ["Delete", "Remove the selected element"],
      ] as const,
    },
    notFound: "I can't find that part of the screen. It may be hidden because the window is small or a panel is closed.",
    steps: [
      {
        title: "Your workspace",
        body: "The sidebar is your map: Projects holds your work, Design Studio is where you create, Templates and Assets keep your starting points and images.",
        done: "you've seen your workspace",
      },
      {
        title: "Create a design",
        body: "Open Design Studio and choose a size, for example Instagram post. Naming it is optional.",
        done: "your design is open",
      },
      {
        title: "Add something",
        body: "Press Text or Rectangle to put your first element on the canvas.",
        done: "you added an element",
      },
      {
        title: "Make it yours",
        body: "Change a colour, a size or a position. You can also drag it, or nudge it with the arrow keys.",
        done: "you changed your element",
      },
      {
        title: "BINHI saves for you",
        body: "A moment after each change your work is saved automatically. You can also press Save (Ctrl+S). Watch for \"Saved\".",
        done: "your work is saved",
      },
      {
        title: "Find your design again",
        body: "Leave the editor, open Projects, and open your design. It will be just as you left it.",
        done: "you found your design again",
      },
      {
        title: "Export your design",
        body: desktop ? "Choose PNG, press Export design, then Export to folder… and pick a folder." : "Choose PNG, press Export design, then press Download PNG.",
        done: desktop ? "your design is exported" : "your design is downloaded",
      },
    ],
    hints: {
      sidebarClosed: "Open the sidebar to see where things are.",
      waitingToLoad: "Waiting for your design to load.",
      selectFirst: "Click an element on the canvas first.",
      notSaved: (detail: string | null) => `Your work isn't saved yet.${detail ? ` ${detail}` : ""} Press Save to try again.`,
      designMissing: "I can't find the design we made. You can make a new one from step 2, or skip this step.",
      exportCancelled: desktop ? "No file was saved. Try Export to folder… again when you're ready." : "No file was saved. Try Download PNG again when you're ready.",
      exportError: (detail: string | null) => `The file could not be saved.${detail ? ` ${detail}` : ""} Try again, or skip this step.`,
      exportWrongType: "That export was not a PNG. Choose PNG as the format and export again, or skip this step.",
      createFailed: (detail: string) => `The design could not be created. ${detail} Try again, or skip this step.`,
    },
  } as const;
}

/** Both builds' wording, so tests can check each. */
export const desktopStrings = copy(true);
export const webStrings = copy(false);
/** The wording for the build that is running. */
export const strings = copy(isDesktopBuild);
