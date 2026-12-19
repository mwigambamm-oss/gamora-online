type Props = {
  className?: string;
};

export default function VerifiedBadge({ className = "inline-block h-[18px] w-[18px] align-middle" }: Props) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      role="img"
      aria-label="Verified"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        fill="#1877F2"
        d="M12 1.2 14.1 2.7 16.7 2.2 18.1 4.4 20.6 5.2 20.8 7.8 22.5 9.8 21.5 12.2 22.1 14.8 20 16.4 19.3 19 16.7 19.5 14.8 21.3 12.3 20.5 9.8 21.4 8 19.5 5.4 19.1 4.7 16.5 2.6 14.9 3.2 12.3 2.2 9.9 3.9 7.9 4.1 5.3 6.6 4.5 8 2.3 10.6 2.8Z"
      />
      <path
        d="m7.6 11.9 2.8 2.8 6-6.1"
        fill="none"
        stroke="#fff"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
