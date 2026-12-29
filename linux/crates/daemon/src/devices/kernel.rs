//! Event nodes and `/dev/uinput`, where the `evdev` crate falls short.

use std::collections::BTreeSet;
use std::fs::OpenOptions;
use std::io;
use std::mem::size_of_val;
use std::os::fd::{AsRawFd, OwnedFd, RawFd};
use std::os::unix::fs::OpenOptionsExt;

use evdev::raw_stream::RawDevice;
use evdev::{BusType, EventType, InputEvent};
use tracing::warn;

use super::ear::is_button;

/// Where a copy says that it is plugged in, followed by how the mouse itself is (see the udev rules).
pub const COPY_PHYS: &str = "mouse-master/";

/// `struct input_mask` in `linux/input.h`.
#[repr(C)]
struct InputMask {
    kind: u32,
    codes_size: u32,
    codes: u64,
}
/// `_IOW(kind, number, size)` in `linux/ioctl.h`.
const fn iow(kind: u8, number: u32, size: usize) -> u32 {
    (1 << 30) | ((size as u32) << 16) | ((kind as u32) << 8) | number
}

/// Which kinds of events are worth waking up for. A kernel before 4.4 doesn't know that, and tells all of them.
pub fn listen_to(fd: RawFd, kinds: &[EventType]) {
    let bits: u32 = kinds.iter().fold(0, |bits, kind| bits | 1 << kind.0);
    let mask = InputMask { kind: EventType::SYNCHRONIZATION.0 as u32, codes_size: 4, codes: &raw const bits as u64 };
    // EVIOCSMASK
    unsafe { libc::ioctl(fd, iow(b'E', 0x93, size_of::<InputMask>()) as _, &raw const mask) };
}

/// The buttons that are down. What hasn't been read about them yet is dropped by that.
pub fn down(dev: &RawDevice) -> BTreeSet<u16> {
    let state = dev.get_key_state().unwrap_or_default();
    state.iter().map(|k| k.0).filter(|c| is_button(*c)).collect()
}

pub fn read(fd: RawFd, events: &mut [InputEvent]) -> io::Result<usize> {
    let n = unsafe { libc::read(fd, events.as_mut_ptr().cast(), size_of_val(events)) };
    if n < 0 { Err(io::Error::last_os_error()) } else { Ok(n as usize / size_of::<InputEvent>()) }
}

pub fn write(fd: RawFd, events: &[InputEvent]) {
    let n = unsafe { libc::write(fd, events.as_ptr().cast(), size_of_val(events)) };
    if n < 0 {
        warn!("cannot pass on what a mouse says: {}", io::Error::last_os_error());
    }
}

/// Looks like the mouse to the desktop, which then has the same settings for it. It is there until this is closed.
///
/// Made by hand, because `evdev` can't tell a device its place: the kernel doesn't know the number it says that with.
pub fn copy_of(dev: &RawDevice) -> io::Result<OwnedFd> {
    let uinput = OpenOptions::new().read(true).write(true).custom_flags(libc::O_NONBLOCK).open("/dev/uinput")?;
    let call = |number: u32, size: usize, value: libc::c_ulong| {
        let request = if size == 0 { ((b'U' as u32) << 8) | number } else { iow(b'U', number, size) };
        let r = unsafe { libc::ioctl(uinput.as_raw_fd(), request as _, value) };
        if r < 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
    };
    // UI_SET_EVBIT, UI_SET_KEYBIT, UI_SET_RELBIT, UI_SET_PROPBIT
    let set = |number: u32, code: u16| call(number, size_of::<libc::c_int>(), code.into());
    set(100, EventType::KEY.0)?;
    dev.supported_keys().into_iter().flat_map(|keys| keys.iter()).try_for_each(|key| set(101, key.0))?;
    set(100, EventType::RELATIVE.0)?;
    dev.supported_relative_axes().into_iter().flat_map(|axes| axes.iter()).try_for_each(|axis| set(102, axis.0))?;
    dev.properties().iter().try_for_each(|property| set(110, property.0))?;
    let id = dev.input_id();
    let bus = match id.bus_type() {
        BusType::BUS_BLUETOOTH => c"mouse-master/bluetooth",
        BusType::BUS_USB => c"mouse-master/usb",
        _ => c"mouse-master/other",
    };
    // UI_SET_PHYS
    call(108, size_of::<*const libc::c_char>(), bus.as_ptr() as _)?;
    let mut setup: libc::uinput_setup = unsafe { std::mem::zeroed() };
    setup.id =
        libc::input_id { bustype: id.bus_type().0, vendor: id.vendor(), product: id.product(), version: id.version() };
    // It ends with a zero.
    let room = setup.name.len() - 1;
    for (to, from) in setup.name[..room].iter_mut().zip(dev.name().unwrap_or("Mouse").bytes()) {
        *to = from as _;
    }
    // UI_DEV_SETUP, UI_DEV_CREATE
    call(3, size_of_val(&setup), &raw const setup as _)?;
    call(1, 0, 0)?;
    Ok(uinput.into())
}
