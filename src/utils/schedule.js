// The booking day is saved as midnight UTC and the time separately as text ("10:00 AM" or
// "As soon as possible"). Reading the hour from the date itself would always show 5:30 AM.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatSchedule(order, { weekday = false } = {}) {
    const d = new Date(order?.preferredDate ?? NaN);
    if (isNaN(d.getTime())) return '';
    const day = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
    const date = weekday ? `${DAYS[d.getUTCDay()]}, ${day}` : `${day}, ${d.getUTCFullYear()}`;
    return order.preferredTime ? `${date} · ${order.preferredTime}` : date;
}
