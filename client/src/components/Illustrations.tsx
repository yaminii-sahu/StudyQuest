export function CompassLogo({ size = 56 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
    >
      {/* Thin outer ring */}
      <circle cx="32" cy="32" r="19.5" stroke="#F6F1DE" strokeWidth="2.1" />
      {/* Top 4-point star */}
      <path d="M32 4.5 L33.8 10.7 L39.5 12.5 L33.8 14.3 L32 18.5 L30.2 14.3 L24.5 12.5 L30.2 10.7 Z" fill="#F6F1DE" />
      {/* Sleek East, South, West cardinal needles */}
      <path d="M32 46.5 L33.4 52 L32 59.5 L30.6 52 Z" fill="#F6F1DE" />
      <path d="M4.5 32 L12 30.6 L17.5 32 L12 33.4 Z" fill="#F6F1DE" />
      <path d="M59.5 32 L52 33.4 L46.5 32 L52 30.6 Z" fill="#F6F1DE" />
      {/* Secondary cross-needle: gold NW pointer + cream SE tail */}
      <path d="M30 30 L19.5 21.5 L28 32 Z" fill="#E9B44C" />
      <path d="M34 34 L41.5 41.5 L32 36 Z" fill="#F6F1DE" />
      {/* Main tilted compass needle (split-shaded) */}
      <path d="M48.5 15.5 L28.5 28.5 L15.5 48.5 L35.5 35.5 Z" fill="#F6F1DE" />
      <path d="M48.5 15.5 L35.5 35.5 L15.5 48.5 L32 32 Z" fill="#DCEADE" />
      {/* Center dark-green pivot */}
      <circle cx="32" cy="32" r="3.6" fill="#193D35" />
    </svg>
  );
}

export function SparkleStar({ size = 22, color = '#F4BC62' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path
        d="M14 2C14.8 9.2 18.8 13.2 26 14C18.8 14.8 14.8 18.8 14 26C13.2 18.8 9.2 14.8 2 14C9.2 13.2 13.2 9.2 14 2Z"
        fill={color}
      />
      <circle cx="22.5" cy="6" r="1.6" fill={color} opacity="0.8" />
    </svg>
  );
}

export function HeaderWatercolorWash() {
  return (
    <svg
      className="header-bg-wash"
      viewBox="0 0 820 220"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="washFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
          <stop offset="72%" stopColor="#FFFFFF" stopOpacity="1" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <mask id="washFadeMask">
          <rect x="0" y="0" width="820" height="220" fill="url(#washFade)" />
        </mask>
      </defs>
      <g mask="url(#washFadeMask)">
        <path
          d="M0 175C48 160 88 128 136 122C194 114 218 156 266 138C324 116 322 52 386 18C434 -8 492 2 558 0H820V220H0V175Z"
          fill="#E6EFE7"
          opacity="0.72"
        />
        <path
          d="M210 220C258 168 308 148 364 112C420 76 472 34 548 16C624 -2 710 0 820 0V220H210Z"
          fill="#D6E5D8"
          opacity="0.62"
        />
        <path
          d="M520 220C572 178 632 114 714 102C758 95 794 106 820 116V220H520Z"
          fill="#B8D1BC"
          opacity="0.48"
        />
      </g>
    </svg>
  );
}

export function StudyDeskIllustration() {
  return (
    <svg
      className="header-illustration"
      viewBox="0 0 280 120"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="deskTopGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#D8C2A6" />
          <stop offset="55%" stopColor="#DFCCB2" />
          <stop offset="100%" stopColor="#CBB293" />
        </linearGradient>
        <linearGradient id="potGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="68%" stopColor="#F1ECE1" />
          <stop offset="100%" stopColor="#DDD6C7" />
        </linearGradient>
        <linearGradient id="bottleGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#2E5F51" />
          <stop offset="55%" stopColor="#1D443A" />
          <stop offset="100%" stopColor="#14322B" />
        </linearGradient>
        <linearGradient id="bookBottomSpine" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#467E66" />
          <stop offset="100%" stopColor="#2C5947" />
        </linearGradient>
        <linearGradient id="bookTopCover" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#88B49B" />
          <stop offset="100%" stopColor="#5C9178" />
        </linearGradient>
        <linearGradient id="pageGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FBF6EC" />
          <stop offset="100%" stopColor="#EADBC3" />
        </linearGradient>
      </defs>

      {/* Delicate botanical sprig on the left */}
      <path
        d="M34 114C30 92 24 74 14 58"
        stroke="#4F7E68"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.78"
      />
      <path d="M14 58C8 50 10 41 17 44C21 49 19 56 14 58Z" fill="#6F9A7E" opacity="0.82" />
      <path d="M22 74C12 70 6 63 10 57C17 58 22 66 22 74Z" fill="#81AB8F" opacity="0.78" />
      <path d="M24 74C32 68 40 64 44 69C40 76 32 78 24 74Z" fill="#6F9A7E" opacity="0.74" />
      <path d="M29 92C20 91 15 86 18 80C25 81 29 86 29 92Z" fill="#8FB59B" opacity="0.72" />
      <path d="M30 94C38 88 46 86 49 91C44 97 36 98 30 94Z" fill="#78A286" opacity="0.7" />

      {/* Subtle floating leaf on right */}
      <path d="M242 68C250 62 260 62 265 68C258 74 248 74 242 68Z" fill="#7DA68A" opacity="0.72" />
      <path d="M242 68L234 71" stroke="#537D66" strokeWidth="1.2" strokeLinecap="round" opacity="0.65" />

      {/* Wooden tabletop shelf */}
      <ellipse cx="152" cy="113" rx="108" ry="11" fill="#B69D7F" opacity="0.52" />
      <ellipse cx="152" cy="108" rx="106" ry="10.5" fill="url(#deskTopGrad)" />
      {/* Soft contact shadows on desk */}
      <ellipse cx="116" cy="103" rx="50" ry="6" fill="#8E7559" opacity="0.28" />
      <ellipse cx="180" cy="103" rx="18" ry="4.5" fill="#8E7559" opacity="0.25" />
      <ellipse cx="206" cy="104" rx="12" ry="3.5" fill="#8E7559" opacity="0.3" />

      {/* === 3D PERSPECTIVE BOTTOM BOOK === */}
      <path
        d="M58 88L118 105L172 93C176 90 176 79 172 76L108 66L58 88Z"
        fill="#1F4236"
      />
      <path
        d="M60 84L118 101C115 92 115 84 119 80L62 70C58 74 57 80 60 84Z"
        fill="url(#pageGrad)"
      />
      <path d="M61 74L115 85" stroke="#CBB79B" strokeWidth="0.9" opacity="0.8" />
      <path d="M60 78L114 90" stroke="#CBB79B" strokeWidth="0.9" opacity="0.75" />
      <path d="M60 82L115 96" stroke="#CBB79B" strokeWidth="0.9" opacity="0.7" />
      <path
        d="M118 101L172 91C176 86 175 76 170 73L119 80C115 84 115 92 118 101Z"
        fill="url(#bookBottomSpine)"
      />
      <path d="M131 79C129 85 129 92 131 98" stroke="#1E4337" strokeWidth="1" opacity="0.4" />
      <path d="M160 75C158 81 158 88 160 93" stroke="#1E4337" strokeWidth="1" opacity="0.4" />
      <path d="M59 70L118 82L171 73L112 61L59 70Z" fill="#396E59" />
      <path d="M59 70L118 82L171 73" stroke="#76A58F" strokeWidth="1" opacity="0.55" />

      {/* === 3D PERSPECTIVE TOP BOOK === */}
      <path
        d="M78 67L120 77L160 68C162 65 162 59 159 57L116 51L78 67Z"
        fill="#3E6E59"
      />
      <path
        d="M80 64L120 74C118 68 118 63 121 60L82 54C79 57 78 61 80 64Z"
        fill="url(#pageGrad)"
      />
      <path d="M80 58L118 65" stroke="#CBB79B" strokeWidth="0.8" opacity="0.7" />
      <path d="M80 61L118 70" stroke="#CBB79B" strokeWidth="0.8" opacity="0.7" />
      <path
        d="M120 74L160 66C163 63 162 57 159 55L121 60C118 63 118 68 120 74Z"
        fill="#6D9E86"
      />
      <path d="M78 53L120 61L160 55L119 47L78 53Z" fill="url(#bookTopCover)" />

      {/* === WHITE CERAMIC POTTED PLANT === */}
      <path
        d="M165 71H195L193 97C193 102 187 104 180 104C173 104 167 102 167 97L165 71Z"
        fill="url(#potGrad)"
        stroke="#D2CAB8"
        strokeWidth="1"
      />
      <ellipse cx="180" cy="71" rx="15" ry="4" fill="#2A3A32" />
      <ellipse cx="180" cy="70.5" rx="13" ry="2.8" fill="#1D2C25" />

      <path d="M180 69C180 56 176 44 168 36" stroke="#1E4135" strokeWidth="1.7" strokeLinecap="round" fill="none" />
      <path d="M180 69C180 52 182 36 186 24" stroke="#1E4135" strokeWidth="1.7" strokeLinecap="round" fill="none" />
      <path d="M180 69C184 56 192 46 202 40" stroke="#1E4135" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <path d="M180 69C174 60 166 54 158 52" stroke="#1E4135" strokeWidth="1.5" strokeLinecap="round" fill="none" />

      <path d="M168 36C158 32 154 22 163 18C171 20 174 30 168 36Z" fill="#467E66" />
      <path d="M186 24C179 14 183 4 191 6C196 12 193 21 186 24Z" fill="#2B5B4A" />
      <path d="M202 40C204 28 213 24 217 32C216 40 209 44 202 40Z" fill="#4C856B" />
      <path d="M158 52C148 50 144 42 152 39C158 40 161 47 158 52Z" fill="#6D9B7E" />
      <path d="M184 47C188 38 197 35 200 42C196 48 189 50 184 47Z" fill="#65967B" />
      <path d="M188 12C189 16 188 19 186 21" stroke="#89B49C" strokeWidth="0.9" strokeLinecap="round" opacity="0.65" />

      {/* === FOREST-GREEN TAPERED BOTTLE / LAMP === */}
      <path
        d="M202 66L210 66L215 102C210 105 202 105 197 102L202 66Z"
        fill="url(#bottleGrad)"
      />
      <ellipse cx="206" cy="102.5" rx="9.5" ry="2.2" fill="#112A24" />
      <rect x="201.5" y="61.5" width="9" height="4.5" rx="1.2" fill="#EFE8DA" />
      <rect x="202" y="57" width="8" height="4.5" rx="1.2" fill="#14322B" />
      <path d="M204 69L200.5 99" stroke="#538A72" strokeWidth="1.2" strokeLinecap="round" opacity="0.4" />
    </svg>
  );
}

export function SleepingCatIllustration() {
  return (
    <svg
      width="100%"
      viewBox="0 0 210 190"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', margin: '0 auto' }}
    >
      {/* Subtle vertical accent stroke above cat matching reference */}
      <path d="M106 18V38" stroke="#9BBAA2" strokeWidth="2.6" strokeLinecap="round" opacity="0.5" />

      {/* Warm gold 4-point sparkle (upper right) */}
      <path
        d="M174 8C175.2 15.5 178.5 18.8 186 20C178.5 21.2 175.2 24.5 174 32C172.8 24.5 169.5 21.2 162 20C169.5 18.8 172.8 15.5 174 8Z"
        fill="#F4BC62"
      />
      {/* Muted sage 4-point sparkles */}
      <path
        d="M36 28C36.9 33.4 39.2 35.7 44.6 36.6C39.2 37.5 36.9 39.8 36 45.2C35.1 39.8 32.8 37.5 27.4 36.6C32.8 35.7 35.1 33.4 36 28Z"
        fill="#B8D1BC"
        opacity="0.72"
      />
      <path
        d="M28 74C28.7 78.2 30.5 80 34.7 80.7C30.5 81.4 28.7 83.2 28 87.4C27.3 83.2 25.5 81.4 21.3 80.7C25.5 80 27.3 78.2 28 74Z"
        fill="#9BBAA2"
        opacity="0.55"
      />
      <circle cx="170" cy="64" r="2.2" fill="#9BBAA2" opacity="0.45" />

      {/* Subtle shadow under books */}
      <ellipse cx="105" cy="176" rx="84" ry="8" fill="#0F2621" opacity="0.55" />

      {/* === BOTTOM THICK BOOK === */}
      {/* Back/bottom green hardcover board */}
      <path
        d="M30 140C24 140 22 146 24 156L28 166C29.5 170 33 172 39 172L168 164C174 163.5 176 160 176 156L173 142L30 140Z"
        fill="#3B6E59"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      {/* Bottom book cream page block */}
      <path
        d="M34 143L106 162L173 147L171 160L106 173L34 157C31 154 31 146 34 143Z"
        fill="#F3EADB"
        stroke="#182A24"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* Subtle page edge lines */}
      <path d="M36 149L105 166L168 152" stroke="#D2C5AE" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M37 154L105 170L168 156" stroke="#D2C5AE" strokeWidth="1.1" strokeLinecap="round" />
      {/* Bottom book top green cover */}
      <path
        d="M28 139L96 124L178 137C182 138 182 143 178 145L108 161C104 162 98 162 94 161L28 145C24 144 24 140 28 139Z"
        fill="#538A72"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      {/* Cream spine highlight */}
      <path d="M31 142L96 156" stroke="#76AB93" strokeWidth="1.6" strokeLinecap="round" opacity="0.65" />
      {/* Cute bookmark ribbon peeking out bottom-left */}
      <path
        d="M52 162L46 177L54 176L60 179L62 165Z"
        fill="#E9DBC2"
        stroke="#182A24"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />

      {/* === TOP THICK BOOK === */}
      {/* Top book cream pages */}
      <path
        d="M114 128L174 118L177 132L114 141Z"
        fill="#F5ECE0"
        stroke="#182A24"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M118 133L173 124" stroke="#D2C5AE" strokeWidth="1.1" strokeLinecap="round" />
      {/* Top book green hardcover */}
      <path
        d="M72 114L138 106L180 117C183 118 183 122 179 124L114 133L72 122Z"
        fill="#6A9E86"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path
        d="M108 131L116 141L178 133"
        stroke="#182A24"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      {/* === SLEEPING CHUNKY CAT === */}
      {/* Curled back / rump on left */}
      <path
        d="M42 135C36 125 38 108 54 102C68 96 86 102 90 118L82 140C62 144 48 142 42 135Z"
        fill="#FAF2E6"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      {/* Peach tabby patch on back */}
      <path
        d="M42 124C40 113 48 104 60 102C62 112 58 122 46 128Z"
        fill="#ECC4A2"
      />
      <path
        d="M42 135C36 125 38 108 54 102C68 96 86 102 90 118"
        stroke="#182A24"
        strokeWidth="2.8"
        fill="none"
        strokeLinecap="round"
      />

      {/* Plump cream front paw resting cozily across books */}
      <path
        d="M64 130C62 123 70 118 82 119L108 122C116 124 120 132 116 140C112 147 98 148 84 146C70 144 65 137 64 130Z"
        fill="#FFF8EE"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      {/* Soft paw toe dimples */}
      <path d="M104 140C106 143 109 144 111 142" stroke="#182A24" strokeWidth="1.7" strokeLinecap="round" />

      {/* Back ear (left) */}
      <path
        d="M72 86L68 58L94 74Z"
        fill="#ECC4A2"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M74 82L72 65L88 75Z" fill="#F2C6B8" />

      {/* Back ear (right) */}
      <path
        d="M126 76L142 54L148 82Z"
        fill="#ECC4A2"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M130 76L141 61L144 79Z" fill="#F2C6B8" />

      {/* Chubby cat head base */}
      <path
        d="M62 110C60 88 76 70 108 69C138 68 156 84 156 106C156 124 138 134 110 134C80 134 64 126 62 110Z"
        fill="#FFF8EE"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Peach cap patch on top/sides of head */}
      <path
        d="M64 103C63 86 78 71 108 70C136 69 152 82 154 98C146 93 136 92 128 96C124 85 112 78 102 82C96 86 90 96 82 99C74 101 68 101 64 103Z"
        fill="#ECC4A2"
      />
      {/* Re-stroke head outline cleanly over patch */}
      <path
        d="M62 110C60 88 76 70 108 69C138 68 156 84 156 106C156 124 138 134 110 134C80 134 64 126 62 110Z"
        stroke="#182A24"
        strokeWidth="2.8"
        fill="none"
        strokeLinejoin="round"
      />

      {/* Three cute tabby forehead stripes */}
      <path d="M104 71L103 83" stroke="#C5916D" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M113 70L113 82" stroke="#C5916D" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M122 72L120 83" stroke="#C5916D" strokeWidth="3" strokeLinecap="round" />

      {/* Closed happy sleeping eyes */}
      <path
        d="M84 106C88 111 94 111 98 105"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M124 104C128 109 134 108 138 102"
        stroke="#182A24"
        strokeWidth="2.8"
        strokeLinecap="round"
      />

      {/* Soft rosy blush cheeks */}
      <ellipse cx="83" cy="116" rx="8" ry="4" fill="#F4BFA9" opacity="0.65" />
      <ellipse cx="141" cy="112" rx="8" ry="4" fill="#F4BFA9" opacity="0.65" />

      {/* Cute little nose & 'w' smile */}
      <ellipse cx="114" cy="111" rx="3.2" ry="2.2" fill="#182A24" />
      <path
        d="M106 117C109 121 113 119 114 114C115 119 119 121 122 117"
        stroke="#182A24"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      {/* Delicate whiskers */}
      <path d="M62 112L51 110" stroke="#182A24" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M63 118L50 120" stroke="#182A24" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M66 123L56 128" stroke="#182A24" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M155 106L166 103" stroke="#182A24" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M155 112L166 113" stroke="#182A24" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function MountainMotivationCard() {
  return (
    <div className="motivation-card" aria-label="Motivational quote: Small steps lead to big results!">
      <p className="motivation-quote">
        Small steps
        <br />
        lead to big
        <br />
        results!
      </p>
      <svg className="motivation-scene" viewBox="0 0 240 165" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="mtnMainLeft" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#94BFA0" />
            <stop offset="100%" stopColor="#65977B" />
          </linearGradient>
          <linearGradient id="mtnMainRight" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6B9E82" />
            <stop offset="100%" stopColor="#467860" />
          </linearGradient>
          <linearGradient id="hillFront" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#B8CCA4" />
            <stop offset="55%" stopColor="#A6BF96" />
            <stop offset="100%" stopColor="#96B188" />
          </linearGradient>
        </defs>

        {/* Soft creamy clouds behind peaks */}
        <path
          d="M0 98Q18 82 40 90Q56 76 78 90Q94 86 106 98V118H0V98Z"
          fill="#F9F7F1"
          opacity="0.72"
        />
        <path
          d="M172 62Q194 42 222 46Q234 40 240 44V98H166Q162 74 172 62Z"
          fill="#FBF9F4"
          opacity="0.82"
        />

        {/* Hollow gold 4-point sparkle star */}
        <path
          d="M44 40C45.6 50.8 49.4 54.6 60.2 56.2C49.4 57.8 45.6 61.6 44 72.4C42.4 61.6 38.6 57.8 27.8 56.2C38.6 54.6 42.4 50.8 44 40Z"
          fill="#FDF8EC"
          stroke="#F4BC62"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <circle cx="64" cy="44" r="1.8" fill="#F4BC62" />
        <circle cx="26" cy="70" r="1.4" fill="#F4BC62" opacity="0.8" />

        {/* Distant muted mountain silhouettes */}
        <path
          d="M0 112Q22 96 42 106Q70 118 98 100Q118 88 140 100Q178 86 218 76Q232 73 240 78V165H0V112Z"
          fill="#CFE0D1"
          opacity="0.8"
        />
        <path
          d="M0 108Q16 98 34 110Q62 128 94 116V165H0V108Z"
          fill="#BFD4C1"
          opacity="0.7"
        />

        {/* Swallowtail waving forest-green flag at peak */}
        <line x1="158" y1="54" x2="158" y2="86" stroke="#1E3F35" strokeWidth="2.6" strokeLinecap="round" />
        <path
          d="M158 55C166 53 174 58 184 56L179 63L185 69C175 72 166 66 158 69V55Z"
          fill="#36765D"
        />
        <path
          d="M158 55C166 53 174 58 184 56"
          stroke="#265A46"
          strokeWidth="1"
          opacity="0.5"
        />

        {/* Main rounded organic mountain */}
        <path
          d="M14 165C48 134 94 116 128 96C146 86 151 80 158 80C165 80 172 88 188 99C210 113 228 121 240 124V165H14Z"
          fill="url(#mtnMainLeft)"
        />
        {/* Shaded right slope with gentle S-curve ridge */}
        <path
          d="M158 80C165 80 172 88 188 99C210 113 228 121 240 124V165H146C150 144 164 134 156 120C148 106 144 96 152 86C154 83 156 80 158 80Z"
          fill="url(#mtnMainRight)"
        />

        {/* Soft mid-layer rolling sage hills */}
        <path
          d="M0 144Q32 134 62 140Q92 146 116 122Q138 108 176 132Q208 148 240 140V165H0V144Z"
          fill="#7AA488"
          opacity="0.72"
        />
        <path
          d="M0 142Q46 138 92 152Q136 132 184 134Q216 136 240 144V165H0V142Z"
          fill="#55876D"
          opacity="0.78"
        />

        {/* Warm mossy foreground meadow */}
        <path
          d="M0 156Q52 144 106 158Q162 136 240 146V165H0V156Z"
          fill="url(#hillFront)"
        />
        {/* Soft dark bush clusters */}
        <path
          d="M0 165Q14 148 34 156Q52 162 66 165H0Z"
          fill="#3E6E58"
          opacity="0.7"
        />
        <path
          d="M150 165Q166 148 188 154Q208 142 228 154Q236 158 240 156V165H150Z"
          fill="#4A7E64"
          opacity="0.82"
        />

        {/* Rounded storybook pine trees (left cluster) */}
        <g>
          <rect x="27" y="138" width="2.4" height="16" rx="1" fill="#1D3E34" />
          <ellipse cx="28.2" cy="133" rx="8" ry="11.5" fill="#2A5B4B" />
          <ellipse cx="28.2" cy="126" rx="5.6" ry="7.8" fill="#366E5A" />

          <rect x="49" y="144" width="2" height="13" rx="1" fill="#1D3E34" />
          <ellipse cx="50" cy="140" rx="6.2" ry="9" fill="#265445" />
          <ellipse cx="50" cy="134" rx="4.2" ry="6" fill="#366E5A" />

          <ellipse cx="64" cy="154" rx="3.4" ry="4.6" fill="#366E5A" />
        </g>

        {/* Rounded storybook pine trees (right cluster) */}
        <g>
          <rect x="174" y="143" width="1.8" height="10" rx="0.9" fill="#1D3E34" />
          <ellipse cx="174.9" cy="140" rx="5" ry="7.5" fill="#2F6450" />

          <rect x="193" y="136" width="2.2" height="16" rx="1" fill="#1D3E34" />
          <ellipse cx="194.1" cy="132" rx="7" ry="10.5" fill="#285948" />
          <ellipse cx="194.1" cy="125" rx="4.8" ry="6.8" fill="#37715B" />

          <rect x="219" y="138" width="2.4" height="15" rx="1" fill="#1D3E34" />
          <ellipse cx="220.2" cy="133" rx="7.6" ry="10.8" fill="#285948" />
          <ellipse cx="220.2" cy="126" rx="5.2" ry="7" fill="#39745E" />
        </g>
      </svg>
    </div>
  );
}

export function FilledCalendarIcon({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect x="4" y="8" width="32" height="27" rx="5" fill="#C9DEC9" />
      <path d="M4 13C4 10.2386 6.23858 8 9 8H31C33.7614 8 36 10.2386 36 13V17H4V13Z" fill="#193D35" />
      <rect x="11" y="4" width="3.5" height="8" rx="1.75" fill="#193D35" />
      <rect x="25.5" y="4" width="3.5" height="8" rx="1.75" fill="#193D35" />
      <rect x="9.5" y="21" width="5" height="4.5" rx="1.2" fill="#36765D" />
      <rect x="17.5" y="21" width="5" height="4.5" rx="1.2" fill="#63987E" />
      <rect x="25.5" y="21" width="5" height="4.5" rx="1.2" fill="#8BB59B" />
      <rect x="9.5" y="28" width="5" height="4.5" rx="1.2" fill="#63987E" />
      <rect x="17.5" y="28" width="5" height="4.5" rx="1.2" fill="#8BB59B" />
      <rect x="25.5" y="28" width="5" height="4.5" rx="1.2" fill="#36765D" />
    </svg>
  );
}

export function SmallLeafAccent() {
  return (
    <svg className="leaf-accent" width="44" height="58" viewBox="0 0 44 58" fill="none" aria-hidden="true">
      <path d="M2 58C6 36 16 18 32 4" stroke="#36765D" strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
      <path d="M14 34C6 32 4 24 8 19C14 21 17 28 14 34Z" fill="#7FA68B" opacity="0.7" />
      <path d="M21 23C15 18 16 10 22 8C26 13 26 20 21 23Z" fill="#36765D" opacity="0.65" />
      <path d="M19 42C26 38 34 38 37 44C31 48 23 47 19 42Z" fill="#9BBBA2" opacity="0.7" />
    </svg>
  );
}

type IconName =
  | 'home'
  | 'calendar'
  | 'chart'
  | 'settings'
  | 'book'
  | 'clock'
  | 'check'
  | 'bolt'
  | 'plus'
  | 'play'
  | 'pause'
  | 'reset'
  | 'bell'
  | 'timer'
  | 'sparkle';

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };

  switch (name) {
    case 'home':
      return (
        <svg {...common}>
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5 9.5V20h14V9.5" />
          <path d="M9.5 20v-6h5v6" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="16" rx="2.5" />
          <path d="M16 3v4M8 3v4M3 10h18" />
          <path d="M8 14h2M14 14h2M8 17h2" />
        </svg>
      );
    case 'chart':
      return (
        <svg {...common}>
          <path d="M4 20h16" />
          <rect x="5.5" y="12" width="3" height="6" rx="0.5" fill="currentColor" stroke="none" />
          <rect x="10.5" y="7" width="3" height="11" rx="0.5" fill="currentColor" stroke="none" />
          <rect x="15.5" y="10" width="3" height="8" rx="0.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 .99-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51.99H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    case 'book':
      return (
        <svg {...common}>
          <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11v17H4.5A2.5 2.5 0 0 0 2 22V5.5z" />
          <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13v17h6.5a2.5 2.5 0 0 1 2.5 2V5.5z" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="M20 6L9 17l-5-5" />
        </svg>
      );
    case 'bolt':
      return (
        <svg {...common}>
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case 'play':
      return (
        <svg {...common}>
          <path d="M8 5v14l11-7L8 5z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'pause':
      return (
        <svg {...common}>
          <rect x="7" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
          <rect x="13.5" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'reset':
      return (
        <svg {...common}>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </svg>
      );
    case 'bell':
      return (
        <svg {...common}>
          <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      );
    case 'timer':
      return (
        <svg {...common}>
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2.5 2.5" />
          <path d="M9 2h6M12 2v3" />
        </svg>
      );
    case 'sparkle':
      return (
        <svg {...common}>
          <path
            d="M12 3c.7 4.6 3.4 7.3 8 8-4.6.7-7.3 3.4-8 8-.7-4.6-3.4-7.3-8-8 4.6-.7 7.3-3.4 8-8z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
  }
}
