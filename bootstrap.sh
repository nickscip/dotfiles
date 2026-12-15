#!/bin/bash

echo "Setting up your Mac"

DOTFILES="$HOME/Developer/Personal/dotfiles"

# Symlinks the .zshrc to the .dotfiles (-f replaces any existing one)
ln -sfw "$DOTFILES/.zshrc" "$HOME/.zshrc"

# Check for Homebrew and install it if we don't have it
if test ! "$(which brew)"; then
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  eval "$(/opt/homebrew/bin/brew shellenv)"
fi

# Update Homebrew recipes
brew update

# Install all our dependencies with bundle (See Brewfile)
brew bundle --file "$DOTFILES/Brewfile"

# Default Node version (other versions install per repo with `fnm install`)
fnm install 22.14.0 && fnm default 22.14.0
eval "$(fnm env --shell bash)" # put node on PATH for the rest of this script (Mason needs npm)

# Create a projects directory
mkdir -p "$HOME/Developer/Work"

# Link app configs into ~/.config (an existing real folder is moved aside to <name>.bak)
mkdir -p "$HOME/.config"
for dir in atuin fish gh-copilot ghostty rex thefuck; do
  target="$HOME/.config/$dir"
  [ -d "$target" ] && [ ! -L "$target" ] && mv "$target" "$target.bak"
  ln -sfn "$DOTFILES/$dir" "$target"
done

# Git aliases (git feat/fix/... conventional commits, git co)
GIT_ALIASES="~/Developer/Personal/dotfiles/git/aliases.gitconfig"
git config --global --get-all include.path | grep -qxF "$GIT_ALIASES" || git config --global --add include.path "$GIT_ALIASES"

# Rex is the main terminal now. Remove the Ghostty session-restore agents a previous
# run installed so they don't reopen Ghostty at login and fight Rex's own session restore.
"$DOTFILES/bin/ghostty-sessions" uninstall

# Make Rex the default handler for executables and shell scripts (Finder's "Open With").
for type in public.unix-executable public.shell-script com.apple.terminal.shell-script; do
  duti -s com.superlogical.rex "$type" all
done

# Neovim config lives in its own repo
[ -d "$HOME/.config/nvim" ] || git clone git@github.com:nickscip/nvim.git "$HOME/.config/nvim"
# Install plugins at their locked versions, then the LSP servers
nvim --headless "+Lazy! restore" "+MasonToolsInstallSync" +qa

# Not in this repo, copy by hand if wanted: ~/.zsh_secrets (optional) and
# ~/.config/ghostty/sounds/bell.wav (licensed sound, gitignored)

# Run this last to load the new .zshrc in a fresh shell
exec zsh
