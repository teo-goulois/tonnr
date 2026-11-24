import {
  Command,
  CommandCollection,
  CommandDialog,
  CommandDialogPopup,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPanel,
  CommandSeparator,
} from "@repo/ui/components/ui/command";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTheme } from "next-themes";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useShortcut, useShortcuts } from "@/lib/shortcuts";
import { m } from "@/paraglide/messages.js";
import { getLocale, setLocale } from "@/paraglide/runtime.js";
import { orpc } from "@/utils/orpc";

import { useSignOut } from "./account-menu";
import { ShortcutKeys } from "./shortcut-keys";
import { openShortcutSettings } from "./shortcut-settings";

type PaletteAction = {
  // What the search matches: the label and its keywords.
  value: string;
  label: string;
  hotkey?: string;
  run: () => void;
};

type PaletteGroup = { value: string; label: string; items: PaletteAction[] };

// A module-level store, so that the button of the bar opens the palette as its shortcut does.
let isOpen = false;
const listeners = new Set<() => void>();

function setOpen(next: boolean) {
  isOpen = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openCommandPalette() {
  setOpen(true);
}

function usePaletteOpen() {
  return useSyncExternalStore(
    subscribe,
    () => isOpen,
    () => false,
  );
}

/** What every reader of the admin has, an operator or not: the theme, the language, the way out. */
function usePreferences(): PaletteGroup {
  const bindings = useShortcuts();
  const signOut = useSignOut();
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return {
    value: "preferences",
    label: m.command_group_preferences(),
    items: [
      {
        value: `${m.shortcut_toggle_theme()} theme light dark`,
        label: isDark ? m.command_theme_light() : m.command_theme_dark(),
        hotkey: bindings["toggle-theme"],
        run: () => setTheme(isDark ? "light" : "dark"),
      },
      {
        value: `${m.shortcut_switch_locale()} language langue english français`,
        label: m.command_switch_locale(),
        hotkey: bindings["switch-locale"],
        run: () => void setLocale(getLocale() === "fr" ? "en" : "fr"),
      },
      {
        value: `${m.command_shortcuts()} keyboard hotkeys`,
        label: m.command_shortcuts(),
        run: openShortcutSettings,
      },
      {
        value: `${m.auth_sign_out()} logout sign out`,
        label: m.auth_sign_out(),
        run: signOut,
      },
    ],
  };
}

// Every page and primary action of the admin, one key press away, and each developer account
// by its name.
export function CommandPalette() {
  const open = usePaletteOpen();
  const navigate = useNavigate();
  const bindings = useShortcuts();
  const preferences = usePreferences();
  // The accounts are asked for when the palette first opens, and not before.
  const developers = useQuery(
    orpc.v1.developers.list.queryOptions({ enabled: open, meta: { quiet: true } }),
  );

  const groups: PaletteGroup[] = [
    {
      value: "navigation",
      label: m.command_group_navigation(),
      items: [
        {
          value: `${m.nav_overview()} overview calls usage stats`,
          label: m.nav_overview(),
          run: () => void navigate({ to: "/" }),
        },
        {
          value: `${m.nav_developers()} developers keys`,
          label: m.nav_developers(),
          run: () => void navigate({ to: "/developers" }),
        },
        {
          value: `${m.nav_activity()} activity history log journal`,
          label: m.nav_activity(),
          run: () => void navigate({ to: "/activity" }),
        },
        {
          value: `${m.nav_accounts()} accounts users`,
          label: m.nav_accounts(),
          run: () => void navigate({ to: "/accounts" }),
        },
        {
          value: `${m.nav_moderation()} moderation spots public publish requests`,
          label: m.nav_moderation(),
          run: () => void navigate({ to: "/moderation" }),
        },
        {
          value: `${m.nav_moderation()} ${m.moderation_kind_guides()} guides contributions lines contested confirm`,
          label: `${m.nav_moderation()} : ${m.moderation_kind_guides()}`,
          run: () => void navigate({ to: "/moderation", search: { kind: "guides" } }),
        },
        {
          value: `${m.nav_moderation()} ${m.moderation_kind_reports()} reports photos videos waves flagged checks exif position nudity`,
          label: `${m.nav_moderation()} : ${m.moderation_kind_reports()}`,
          run: () => void navigate({ to: "/moderation", search: { kind: "reports" } }),
        },
        {
          value: `${m.nav_catalogue()} catalogue breaks spots map merge edit`,
          label: m.nav_catalogue(),
          run: () => void navigate({ to: "/catalogue" }),
        },
        {
          value: `${m.nav_webcams()} webcams cams gosurf windy youtube skaping`,
          label: m.nav_webcams(),
          run: () => void navigate({ to: "/webcams" }),
        },
        {
          value: `${m.nav_catalogue()} ${m.catalogue_tab_import()} import candidates queue list book`,
          label: `${m.nav_catalogue()} : ${m.catalogue_tab_import()}`,
          run: () => void navigate({ to: "/catalogue/import" }),
        },
        {
          value: `${m.nav_catalogue()} ${m.catalogue_tab_sources()} private sources versions research provenance`,
          label: `${m.nav_catalogue()} : ${m.catalogue_tab_sources()}`,
          run: () => void navigate({ to: "/catalogue/sources" }),
        },
        {
          value: `${m.catalogue_filter_close()} duplicates close pairs doublons`,
          label: `${m.nav_catalogue()} : ${m.catalogue_filter_close()}`,
          run: () => void navigate({ to: "/catalogue", search: { filter: "close" } }),
        },
        {
          value: `${m.nav_instance()} instance state status worker jobs providers health`,
          label: m.nav_instance(),
          run: () => void navigate({ to: "/instance" }),
        },
      ],
    },
    {
      value: "actions",
      label: m.command_group_actions(),
      items: [
        {
          value: `${m.developer_new()} new create add`,
          label: m.developer_new(),
          hotkey: bindings["new-developer"],
          run: () => void navigate({ to: "/developers", search: { new: true } }),
        },
        {
          value: `${m.visitors_close_command()} visitors wall login busy demand`,
          label: m.visitors_close_command(),
          run: () => void navigate({ to: "/instance", search: { visitors: "close" } }),
        },
        {
          value: `${m.visitors_open_command()} visitors wall login everyone`,
          label: m.visitors_open_command(),
          run: () => void navigate({ to: "/instance", search: { visitors: "open" } }),
        },
        {
          value: `${m.errors_off_command()} errors reports posthog exceptions`,
          label: m.errors_off_command(),
          run: () => void navigate({ to: "/instance", search: { errors: "off" } }),
        },
        {
          value: `${m.errors_on_command()} errors reports posthog exceptions`,
          label: m.errors_on_command(),
          run: () => void navigate({ to: "/instance", search: { errors: "on" } }),
        },
        {
          value: `${m.media_off_command()} media photos videos uploads bucket`,
          label: m.media_off_command(),
          run: () => void navigate({ to: "/instance", search: { media: "off" } }),
        },
        {
          value: `${m.media_on_command()} media photos videos uploads bucket`,
          label: m.media_on_command(),
          run: () => void navigate({ to: "/instance", search: { media: "on" } }),
        },
      ],
    },
    {
      value: "developers",
      label: m.nav_developers(),
      items: (developers.data?.developers ?? []).map((developer) => ({
        // Two accounts may have one name: the id tells them apart for the list.
        value: `${developer.name} ${developer.contact ?? ""} ${developer.id}`,
        label: developer.name,
        run: () =>
          void navigate({ to: "/developers/$developerId", params: { developerId: developer.id } }),
      })),
    },
    preferences,
  ];

  return <Palette open={open} groups={groups} placeholder={m.command_palette_placeholder()} />;
}

type ConsolePaletteProps = {
  // The developer accounts the reader is a member of: the layout has them already.
  developers: { id: string; name: string }[];
};

// The palette of the console: the developer accounts the reader is a member of, and its
// preferences. None of an operator's pages or actions is here, nor anything asked of the API
// that an operator alone may ask.
export function ConsolePalette({ developers }: ConsolePaletteProps) {
  const open = usePaletteOpen();
  const navigate = useNavigate();
  const preferences = usePreferences();

  const groups: PaletteGroup[] = [
    {
      value: "developers",
      label: m.nav_developers(),
      items: developers.map((developer) => ({
        value: `${developer.name} ${developer.id}`,
        label: developer.name,
        run: () =>
          void navigate({ to: "/console/$developerId", params: { developerId: developer.id } }),
      })),
    },
    preferences,
  ];

  return <Palette open={open} groups={groups} placeholder={m.console_palette_placeholder()} />;
}

type PaletteProps = { open: boolean; groups: PaletteGroup[]; placeholder: string };

/** The dialog itself: what it is given to search, and the shortcut that opens and closes it. */
function Palette({ open, groups: every, placeholder }: PaletteProps) {
  const [query, setQuery] = useState("");
  const bindings = useShortcuts();
  const groups = every.filter((group) => group.items.length > 0);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setQuery("");
  }

  // Its shortcut closes it as well. Over another dialog it does nothing: choosing a page there
  // would leave what the dialog shows.
  useShortcut("command-palette", bindings, () => handleOpenChange(!open), { evenInDialog: open });
  // The palette does not stay open for whoever signs in next.
  useEffect(() => () => setOpen(false), []);

  function runAction(action: PaletteAction) {
    handleOpenChange(false);
    action.run();
  }

  return (
    <CommandDialog open={open} onOpenChange={handleOpenChange}>
      <CommandDialogPopup aria-label={m.command_palette_label()}>
        <Command
          items={groups}
          itemToStringValue={(item) => (item as PaletteAction).value}
          value={query}
          onValueChange={setQuery}
        >
          <CommandInput placeholder={placeholder} />
          <CommandPanel>
            <CommandEmpty>{m.command_palette_empty()}</CommandEmpty>
            <CommandList>
              {(group: PaletteGroup, index: number) => (
                <CommandGroup key={group.value} items={group.items}>
                  <CommandGroupLabel>{group.label}</CommandGroupLabel>
                  <CommandCollection>
                    {(action: PaletteAction) => (
                      <CommandItem
                        key={action.value}
                        value={action.value}
                        className="flex items-center gap-xs"
                        onClick={() => runAction(action)}
                      >
                        <span className="flex-1 truncate">{action.label}</span>
                        {action.hotkey ? <ShortcutKeys hotkey={action.hotkey} /> : null}
                      </CommandItem>
                    )}
                  </CommandCollection>
                  {index < groups.length - 1 ? <CommandSeparator /> : null}
                </CommandGroup>
              )}
            </CommandList>
          </CommandPanel>
        </Command>
      </CommandDialogPopup>
    </CommandDialog>
  );
}
