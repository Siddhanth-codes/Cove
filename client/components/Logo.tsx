'use client';

interface LogoProps {
  /** CSS color for the logo fill.
   *  Dark theme → light color e.g. "#fcfcfc"
   *  Light theme → dark color e.g. "#0a0a0f"
   */
  color?: string;
  className?: string;
}

const Logo = ({ color = '#fcfcfc', className = '' }: LogoProps) => {
  return (
    <svg
      viewBox="0 0 300 300"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Cove logo"
      role="img"
      fill="none"
    >
      {/* ── Hexagonal C mark ── */}
      <path
        fill={color}
        d={[
          // Start at gap-top (right side), trace outer hexagon clockwise
          'M 241 100',
          'L 204 36', // upper-right vertex
          'L 96 36',  // upper-left vertex
          'L 42 130', // left vertex
          'L 96 224', // lower-left vertex
          'L 204 224',// lower-right vertex
          'L 241 160',// gap-bottom (right side)
          // Cross inward, trace inner hexagon back
          'L 194 157',
          'L 180 182',// inner lower-right
          'L 120 182',// inner lower-left
          'L 90 130', // inner left
          'L 120 78', // inner upper-left
          'L 180 78', // inner upper-right
          'L 194 103',
          'Z',
        ].join(' ')}
      />

      {/* ── COVE wordmark ── */}
      <text
        x="150"
        y="280"
        textAnchor="middle"
        fill={color}
        fontFamily="Inter, 'Arial Black', 'Helvetica Neue', sans-serif"
        fontWeight="900"
        fontSize="52"
        letterSpacing="6"
      >
        COVE
      </text>
    </svg>
  );
};

export default Logo;
