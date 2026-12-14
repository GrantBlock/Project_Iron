// SPDX-License-Identifier: AGPL-3.0-only
export default function App() {
  return (
    <div data-testid="netting-shell" className="netting-shell">
      <header className="netting-topbar">Netting</header>
      <main className="netting-desktop" />
      <footer className="netting-taskbar" data-testid="netting-taskbar" />
    </div>
  );
}
