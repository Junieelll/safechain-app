export function formatDateTime(s: string) {
  const d = new Date(s);
  return (
    d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) +
    " • " +
    d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })
  );
}

export function formatIncidentType(t: string) {
  return t.charAt(0).toUpperCase() + t.slice(1) + " Emergency";
}