cask "mindforge" do
  version "0.1.14"
  sha256 :no_check # Automatically pinned by .github/workflows/release.yml on each tagged release

  url "https://github.com/mindforge-ide/mindforge/releases/download/v#{version}/MINDFORGE-#{version}-universal.dmg"
  name "MINDFORGE IDE"
  desc "Python, SQL, and Neovim-first IDE with live init.lua, VS Code settings.json, and Knowledge Graph"
  homepage "https://github.com/mindforge-ide/mindforge"

  depends_on macos: ">= :monterey"

  app "MINDFORGE.app"
  binary "#{appdir}/MINDFORGE.app/Contents/MacOS/mindforge"

  zap trash: [
    "~/Library/Application Support/MINDFORGE",
    "~/Library/Preferences/dev.mindforge.ide.plist",
    "~/Library/Caches/dev.mindforge.ide",
  ]
end
