import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { EMPTY_PROGRESS, STORAGE_KEY } from "../src/progress";

function open(path: string, progress = EMPTY_PROGRESS) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  window.history.replaceState({}, "", path);
  return render(<App />);
}

describe("learning application", () => {
  it("shows five modules and blocks locked direct navigation", () => {
    const home = open("/learning/");
    expect(screen.getByRole("heading", { name: "Five modules, one clear path" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Too Good to Be True?" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Over-the-Counter vs. Prescription" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Before You Believe the Big Promise — Current" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Every Claim Has a Starting Point — Locked" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /continue learning/i })).toBeEnabled();

    home.unmount();
    window.history.replaceState({}, "", "/learning/modules/placeholder-module-3");
    render(<App />);
    expect(screen.getByRole("heading", { name: "What Regulatory Status Really Means" })).toBeInTheDocument();
    expect(screen.getByText(/complete every required lesson/i)).toBeInTheDocument();
  });

  it("shows Start, Review, and locked explanations from roadmap nodes", async () => {
    const user = userEvent.setup();
    open("/learning/", {
      ...EMPTY_PROGRESS,
      completedLessonIds: ["article-1", "practice-1.1"],
    });
    await user.click(screen.getByRole("button", { name: "Words That Should Make You Pause — Current" }));
    expect(screen.getByRole("region", { name: "Selected lesson" })).toHaveTextContent("Current");
    expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Before You Believe the Big Promise — Completed" }));
    expect(screen.getByRole("button", { name: "Review" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Every Claim Has a Starting Point — Locked" }));
    expect(screen.getByRole("region", { name: "Selected lesson" })).toHaveTextContent(/complete every required lesson in the previous module/i);
  });

  it("keeps missing scanner routes inert and shows real account setup requirements", async () => {
    const user = userEvent.setup();
    open("/learning/");
    await user.click(screen.getByRole("button", { name: "Scan — setup required" }));
    expect(screen.getByRole("status")).toHaveTextContent(/scan requires host-app setup/i);
    expect(window.location.pathname).toBe("/learning/");
    await user.click(screen.getByRole("button", { name: "Dismiss setup message" }));
    await user.click(screen.getByRole("button", { name: "Guest account — Supabase setup required" }));
    expect(screen.getByRole("dialog", { name: "Account" })).toHaveTextContent(/connect supabase to continue/i);
    expect(screen.getByText(/guest learning still works/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close panel" }));
    await user.click(screen.getByRole("button", { name: "Friends — Supabase setup required" }));
    expect(screen.getByRole("dialog", { name: "Friends" })).toHaveTextContent(/connect supabase to continue/i);
    expect(window.location.pathname).toBe("/learning/");
  });

  it("supports keyboard selection of roadmap nodes", async () => {
    const user = userEvent.setup();
    open("/learning/", { ...EMPTY_PROGRESS, completedLessonIds: ["article-1"] });
    const node = screen.getByRole("button", { name: "Words That Should Make You Pause — Available" });
    node.focus();
    await user.keyboard("{Enter}");
    expect(node).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("region", { name: "Selected lesson" })).toHaveTextContent("Words That Should Make You Pause");
  });

  it("keeps practices locked until the module article is completed", () => {
    open("/learning/lessons/practice-1.1");
    expect(screen.getByRole("heading", { name: "Too Good to Be True?" })).toBeInTheDocument();
    expect(screen.getAllByText(/finish the introduction article/i)).toHaveLength(5);
    expect(screen.queryByText(/assess the wording shown/i)).not.toBeInTheDocument();
  });

  it("completes reading, unlocks practices, and does not change the streak", async () => {
    const user = userEvent.setup();
    open("/learning/lessons/article-1");
    expect(screen.getByRole("heading", { name: "Before You Believe the Big Promise" })).toBeInTheDocument();
    expect(screen.getByText(/about 2 min read/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /i’ve finished reading/i }));
    expect(screen.getByText(/practices unlocked/i)).toBeInTheDocument();
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
    expect(saved.completedLessonIds).toContain("article-1");
    expect(saved.activityDates).toEqual([]);
    expect(screen.getByRole("button", { name: "Start a practice" })).toBeEnabled();
  });

  it("shows supportive retry feedback and advances after a correct answer", async () => {
    const user = userEvent.setup();
    open("/learning/lessons/practice-1.1", { ...EMPTY_PROGRESS, completedLessonIds: ["article-1"] });
    await user.click(screen.getByRole("button", { name: "Wording acknowledges limits" }));
    await user.click(screen.getByRole("button", { name: "Check answer" }));
    expect(screen.getByText("Let’s try that again")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await user.click(screen.getByRole("button", { name: "Overstated or misleading wording" }));
    await user.click(screen.getByRole("button", { name: "Check answer" }));
    expect(screen.getByText("Answer reviewed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /evaluating health information/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Question 2 of 5")).toBeInTheDocument();
  });

  it("resumes the saved question after refresh", () => {
    open("/learning/lessons/practice-1.1", {
      ...EMPTY_PROGRESS,
      completedLessonIds: ["article-1"],
      activeLesson: { lessonId: "practice-1.1", nodeId: "1.1.3", visibleMessageCount: 3, reviewedFeedbackIds: ["1.1.1", "1.1.2"] },
    });
    expect(screen.getByText("Question 3 of 5")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /select both claims that overpromise/i })).toBeInTheDocument();
  });

  it("keeps a completed article available to reread", () => {
    open("/learning/modules/placeholder-module-1", { ...EMPTY_PROGRESS, completedLessonIds: ["article-1"] });
    expect(screen.getByRole("button", { name: "Reread" })).toBeEnabled();
    expect(screen.getAllByRole("button", { name: "Start" })).toHaveLength(5);
  });
});
