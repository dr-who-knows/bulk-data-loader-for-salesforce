/** The logo: the body takes the text colour, the details the side menu's background. */
export function PelicanIcon() {
  return (
    <svg viewBox="0 0 32 32" width="1em" height="1em" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2.5c-4 0-6.5 3-6.5 6.5 0 3 2 4.5 2 7S3 20 3 24.5c0 3 2 5 5 5h12c0-4.5-3.5-6.5-7-8-2-1-2.5-2.5-1.5-4.5L17 9c.2-3.5-2-6.5-5-6.5Z"
      />
      <path
        fill="#f0a32f"
        d="M16 6 30 19.5l-1 2c-2 .2-3 .5-4 1.5-3 3-8.5 2.5-11-.5-2-2.5-2-6-.5-8.5Z"
      />
      <path fill="none" stroke="var(--nav)" strokeWidth="1.1" d="M14.5 12 29 20" />
      <circle fill="var(--nav)" cx="11.5" cy="7.5" r="1.6" />
    </svg>
  );
}
