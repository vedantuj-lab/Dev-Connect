export function BrandMark({
  showPro = true,
  className = '',
}: {
  showPro?: boolean;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-3 select-none ${className}`}>
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        data-testid="devconnect-logo-svg"
        className="h-8 w-8 sm:h-9 sm:w-9 shrink-0 text-[#FFFFFF]"
      >
        {/* Outer octagonal network frame */}
        <polygon
          points="11,2 25,2 34,11 34,25 25,34 11,34 2,25 2,11"
          stroke="currentColor"
          strokeOpacity="0.4"
          strokeWidth="1.25"
        />
        {/* Digital network pathways connecting developer nodes */}
        <path
          d="M11 11L25 11L25 25L11 25Z"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="1.1"
        />
        <path
          d="M11 11L18 18M25 11L18 18M18 18L11 25M18 18L25 25M18 6V18M6 18H18M18 18H30M18 18V30"
          stroke="currentColor"
          strokeOpacity="0.85"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
        {/* Connected node vertices */}
        <circle cx="11" cy="11" r="2" fill="currentColor" />
        <circle cx="25" cy="11" r="2" fill="currentColor" />
        <circle cx="11" cy="25" r="2" fill="currentColor" />
        <circle cx="25" cy="25" r="2" fill="currentColor" />
        <circle cx="18" cy="6" r="1.5" fill="currentColor" fillOpacity="0.85" />
        <circle cx="30" cy="18" r="1.5" fill="currentColor" fillOpacity="0.85" />
        <circle cx="18" cy="30" r="1.5" fill="currentColor" fillOpacity="0.85" />
        <circle cx="6" cy="18" r="1.5" fill="currentColor" fillOpacity="0.85" />
        {/* Core hub node */}
        <circle cx="18" cy="18" r="3" fill="currentColor" />
      </svg>

      <span className="inline-flex items-baseline gap-2 whitespace-nowrap">
        <span className="font-inter font-light text-xs sm:text-sm uppercase tracking-[0.28em] text-[#FFFFFF]">
          DEVCONNECT
        </span>
        {showPro && (
          <span className="font-inter font-medium text-[10px] uppercase tracking-[0.22em] text-[#4F8CFF]">
            PRO
          </span>
        )}
      </span>
    </span>
  );
}
