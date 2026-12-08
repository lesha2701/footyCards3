import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const music = vi.hoisted(() => ({
  state: { track: { key: "move_as_one", title: "Move as One", url: "a.mp3" }, playing: true, enabled: true },
  listeners: new Set<() => void>(),
  next: vi.fn(),
  prev: vi.fn(),
  pick: vi.fn(),
  pause: vi.fn(),
  setEnabled: vi.fn(),
}));

vi.mock("@/lib/music", () => ({
  TRACKS: [
    { key: "campeones", title: "Campeones", url: "c.mp3" },
    { key: "move_as_one", title: "Move as One", url: "a.mp3" },
  ],
  installMusic: () => undefined,
  isMusicRoute: (p: string) => !p.startsWith("/play/"),
  setMusicRoute: () => undefined,
  nextMusicTrack: music.next,
  prevMusicTrack: music.prev,
  playMusicTrack: music.pick,
  toggleMusicPause: music.pause,
  setMusicEnabled: (on: boolean) => {
    music.setEnabled(on);
    music.state = { ...music.state, enabled: on };
    music.listeners.forEach((l) => l());
  },
  musicState: () => music.state,
  subscribeMusic: (l: () => void) => {
    music.listeners.add(l);
    return () => music.listeners.delete(l);
  },
}));

import MenuMusic from "@/components/common/MenuMusic";
import { useUiStore } from "@/store/uiStore";

function renderAt(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MenuMusic />
    </MemoryRouter>,
  );
}

describe("MenuMusic player", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    music.state = { ...music.state, enabled: true, playing: true };
  });

  it("the header disc opens the player to skip, go back, pick, switch off and fold", async () => {
    renderAt();
    expect(screen.getByTestId("now-playing")).toHaveTextContent("Move as One");
    act(() => vi.advanceTimersByTime(4500));
    vi.useRealTimers();

    act(() => useUiStore.getState().setMusicOpen(true)); // the header's disc
    const player = within(screen.getByTestId("music-player"));
    fireEvent.click(player.getByRole("button", { name: "Следующий трек" }));
    fireEvent.click(player.getByRole("button", { name: "Предыдущий трек" }));
    fireEvent.click(player.getByRole("button", { name: "Пауза" }));
    fireEvent.click(player.getByRole("button", { name: /Campeones/ }));
    expect(music.next).toHaveBeenCalled();
    expect(music.prev).toHaveBeenCalled();
    expect(music.pause).toHaveBeenCalled();
    expect(music.pick).toHaveBeenCalledWith("campeones");

    fireEvent.click(player.getByRole("button", { name: /Выключить музыку/ }));
    expect(music.setEnabled).toHaveBeenCalledWith(false);
    expect(screen.getByText("Музыка выключена")).toBeInTheDocument();
    expect(player.getByRole("button", { name: /Включить музыку/ })).toBeInTheDocument();

    fireEvent.click(player.getByRole("button", { name: "Свернуть плеер" }));
    expect(useUiStore.getState().musicOpen).toBe(false);
  });

  it("a tap on «Сейчас играет» opens the player", () => {
    act(() => useUiStore.getState().setMusicOpen(false));
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: "Открыть плеер" }));
    expect(useUiStore.getState().musicOpen).toBe(true);
    expect(screen.getByTestId("music-player")).toBeInTheDocument();
  });

  it("is not shown in games", () => {
    renderAt("/play/penalty");
    expect(screen.queryByTestId("music-player")).not.toBeInTheDocument();
    expect(screen.queryByTestId("now-playing")).not.toBeInTheDocument();
  });
});
