//! The title bar, in the colour of the page. GTK's own would look for its signs in a theme that not every desktop has.

use gtk::{cairo, gdk, prelude::*};

/// The ground of the page and its words, see ui/src/style.css.
const STYLE: &str = "
headerbar.mouse-master { background: #0b0b0b; border: none; box-shadow: none; min-height: 40px; padding: 0 6px; }
headerbar.mouse-master .title { color: #a9a9a9; font-weight: 500; font-size: 13px; }
headerbar.mouse-master:backdrop .title { color: #686868; }
headerbar.mouse-master button { background: none; border: none; box-shadow: none; outline: none; color: #a9a9a9;
  min-width: 28px; min-height: 28px; margin: 0; padding: 0; border-radius: 14px; transition: background .15s, color .15s; }
headerbar.mouse-master button:backdrop { color: #686868; }
headerbar.mouse-master button:hover { background: rgba(255, 255, 255, .1); color: #ffffff; }
headerbar.mouse-master button:active { background: rgba(255, 255, 255, .17); }";

pub fn put_on(window: &gtk::ApplicationWindow) {
    let style = gtk::CssProvider::new();
    if let (Ok(()), Some(screen)) = (style.load_from_data(STYLE.as_bytes()), gdk::Screen::default()) {
        gtk::StyleContext::add_provider_for_screen(&screen, &style, gtk::STYLE_PROVIDER_PRIORITY_APPLICATION);
    }
    let bar = gtk::HeaderBar::builder().title("Mouse Master").has_subtitle(false).build();
    bar.style_context().add_class("mouse-master");
    // Which buttons there are, and on which side, is for the desktop to say: `close,minimize:` or `:close`.
    let layout = gtk::Settings::default()
        .and_then(|s| s.gtk_decoration_layout())
        .unwrap_or_else(|| ":minimize,maximize,close".into());
    let (left, right) = layout.split_once(':').unwrap_or((&layout, ""));
    for sign in left.split(',').filter_map(Sign::of) {
        bar.pack_start(&sign.button(window));
    }
    for sign in right.rsplit(',').filter_map(Sign::of) {
        bar.pack_end(&sign.button(window));
    }
    window.set_titlebar(Some(&bar));
    bar.show_all();
}

#[derive(Clone, Copy)]
enum Sign {
    Minimize,
    Maximize,
    Close,
}

impl Sign {
    fn of(name: &str) -> Option<Sign> {
        match name.trim() {
            "minimize" => Some(Sign::Minimize),
            "maximize" => Some(Sign::Maximize),
            "close" => Some(Sign::Close),
            _ => None,
        }
    }

    fn button(self, window: &gtk::ApplicationWindow) -> gtk::Button {
        let area = gtk::DrawingArea::builder()
            .width_request(16)
            .height_request(16)
            .halign(gtk::Align::Center)
            .valign(gtk::Align::Center)
            .build();
        area.connect_draw(move |area, to| {
            let style = area.style_context();
            let colour = style.color(style.state());
            to.set_source_rgba(colour.red(), colour.green(), colour.blue(), colour.alpha());
            let _ = self.draw(to);
            gtk::glib::Propagation::Proceed
        });
        let button = gtk::Button::builder().child(&area).can_focus(false).valign(gtk::Align::Center).build();
        let name = match self {
            Sign::Minimize => "Minimize",
            Sign::Maximize => "Maximize",
            Sign::Close => "Close",
        };
        if let Some(told) = button.accessible() {
            told.set_name(name);
        }
        let window = window.downgrade();
        button.connect_clicked(move |_| {
            let Some(window) = window.upgrade() else { return };
            match self {
                Sign::Minimize => window.iconify(),
                Sign::Maximize if window.is_maximized() => window.unmaximize(),
                Sign::Maximize => window.maximize(),
                Sign::Close => window.close(),
            }
        });
        button
    }

    /// In a square of 16.
    fn draw(self, to: &cairo::Context) -> Result<(), cairo::Error> {
        to.set_line_width(1.3);
        to.set_line_cap(cairo::LineCap::Round);
        to.set_line_join(cairo::LineJoin::Round);
        match self {
            Sign::Minimize => {
                to.move_to(4.0, 8.0);
                to.line_to(12.0, 8.0);
            }
            Sign::Maximize => {
                let quarter = std::f64::consts::FRAC_PI_2;
                for (i, (x, y)) in [(10.8, 5.2), (10.8, 10.8), (5.2, 10.8), (5.2, 5.2)].into_iter().enumerate() {
                    to.arc(x, y, 1.2, quarter * (i as f64 - 1.0), quarter * i as f64);
                }
                to.close_path();
            }
            Sign::Close => {
                to.move_to(4.5, 4.5);
                to.line_to(11.5, 11.5);
                to.move_to(11.5, 4.5);
                to.line_to(4.5, 11.5);
            }
        }
        to.stroke()
    }
}
