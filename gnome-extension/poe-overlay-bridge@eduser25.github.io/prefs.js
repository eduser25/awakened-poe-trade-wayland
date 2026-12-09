// Preferences: the list of game window titles an overlay tool may target.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const KEY = 'window-titles';

export default class PoeOverlayBridgePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;

        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: 'Game Window Titles',
            description: 'Overlay tools can only use windows whose title is exactly one of these. ' +
                'Add your game client\'s title here if it differs, for example on a localized client.',
        });
        page.add(group);
        window.add(page);

        const addRow = new Adw.EntryRow({title: 'Add a window title', show_apply_button: true});
        addRow.connect('apply', () => {
            const title = addRow.get_text();
            const titles = settings.get_strv(KEY);
            if (title !== '' && !titles.includes(title))
                settings.set_strv(KEY, [...titles, title]);
            addRow.set_text('');
        });

        let rows = [];
        const rebuild = () => {
            for (const row of rows)
                group.remove(row);
            group.remove(addRow);
            rows = settings.get_strv(KEY).map(title => {
                const row = new Adw.ActionRow({title});
                const remove = new Gtk.Button({
                    icon_name: 'user-trash-symbolic',
                    valign: Gtk.Align.CENTER,
                    tooltip_text: 'Remove',
                    css_classes: ['flat'],
                });
                remove.connect('clicked', () => {
                    settings.set_strv(KEY, settings.get_strv(KEY).filter(t => t !== title));
                });
                row.add_suffix(remove);
                group.add(row);
                return row;
            });
            group.add(addRow);
        };
        group.add(addRow);
        rebuild();
        const changedId = settings.connect(`changed::${KEY}`, rebuild);
        window.connect('close-request', () => {
            settings.disconnect(changedId);
            return false;
        });
    }
}
