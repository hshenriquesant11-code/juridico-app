import { useId } from "react";

// A luz da ilustração acompanha a saudação em horário de Brasília.
export function Arcades() {
  const name = useId();
  const paint = (part: string) => "url(#" + name + part + ")";
  return (
    <svg
      className="day-scene"
      aria-hidden="true"
      viewBox="0 0 600 230"
      preserveAspectRatio="xMaxYMid slice"
    >
      <defs>
        <mask id={name + "moon"}>
          <rect width="600" height="230" fill="white" />
          <circle className="day-moon" cx="418" cy="83" r="26" fill="black" />
        </mask>
        <linearGradient id={name + "sky"} x2="0" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset=".43" stopColor="var(--haze)" />
          <stop offset=".69" stopColor="var(--sunset)" />
          <stop offset="1" stopColor="#965f9f" />
        </linearGradient>
        <radialGradient id={name + "light"}>
          <stop stopColor="#fff7dc" stopOpacity=".94" />
          <stop offset=".38" stopColor="#ffdc9d" stopOpacity=".45" />
          <stop offset="1" stopColor="#ffe7c7" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={name + "face"} x2=".78" y2=".6">
          <stop stopColor="#1c1549" />
          <stop offset=".73" stopColor="#574493" />
          <stop offset="1" stopColor="#2b215b" />
        </linearGradient>
        <linearGradient id={name + "rim"}>
          <stop stopColor="#795ca1" />
          <stop offset=".55" stopColor="#d8adce" />
          <stop offset="1" stopColor="#ffe2b7" />
        </linearGradient>
        <linearGradient id={name + "stone"} x2="0" y2="1">
          <stop stopColor="#c485ba" />
          <stop offset=".18" stopColor="#745caa" />
          <stop offset="1" stopColor="#231947" />
        </linearGradient>
        <path
          id={name + "tree"}
          d="M-1 0v-9q-9-1-4-32Q-3-59 0-67q3 8 5 26Q10-10 1-9V0Z"
        />
        <path id={name + "glint"} d="M0-5Q0 0 4 0Q0 0 0 5Q0 0-4 0Q0 0 0-5" />
      </defs>
      <path fill={paint("sky")} d="M0 0H600V230H0Z" />
      <g className="day-sun">
        <circle cx="408" cy="91" r="100" fill={paint("light")} />
        <circle cx="408" cy="91" r="29" fill="#fff6d9" mask={paint("moon")} />
        <g stroke="#ffefd3" opacity=".54" strokeWidth=".6" fill="none">
          <circle cx="408" cy="91" r="40" />
          <circle cx="408" cy="91" r="58" />
        </g>
      </g>
      <g fill="#fff4df" opacity=".88">
        {[
          [365, 49],
          [477, 86],
          [264, 45],
          [358, 100],
          [574, 54],
          [452, 26],
          [295, 121],
        ].map(([x, y]) => (
          <use key={x} href={"#" + name + "glint"} x={x} y={y} />
        ))}
      </g>
      <path
        d="M176 108H357M299 98H390M452 81H587M225 78H313M423 120H566"
        stroke="#fff3da"
        strokeWidth="1.3"
        opacity=".36"
      />
      <path
        d="M0 144L170 97Q228 80 292 118T392 129Q422 127 467 106T534 104L600 90V182H0Z"
        fill="#9368ad"
        opacity=".56"
      />
      <path
        d="M0 120Q224 88 317 129T440 139Q497 105 600 127V176H0Z"
        fill="#513882"
        opacity=".6"
      />
      <path
        d="M0 126Q245 113 329 145T499 147Q547 126 600 127V171H0Z"
        fill="#332566"
      />
      <path d="M0 162H600V230H0Z" fill={paint("stone")} />
      <path d="M369 162H438L553 230H220Z" fill={paint("rim")} opacity=".66" />
      <path
        d="M0 164H600M0 171H600M0 181H600M0 196H600M0 218H600M400 162L376 230M412 162L476 230M353 162L93 230M455 162L600 216"
        fill="none"
        stroke="#3d2b6b"
        strokeWidth=".8"
        opacity=".65"
      />
      <path
        d="M245 163L80 203H168L282 163ZM484 168L565 230H600V203L510 168Z"
        fill="#211644"
        opacity=".66"
      />
      <g fill="#261949">
        <use
          href={"#" + name + "tree"}
          transform="translate(339 162) scale(.85 1.3)"
        />
        <use
          href={"#" + name + "tree"}
          transform="translate(349 162) scale(.58 .8)"
        />
        <use
          href={"#" + name + "tree"}
          transform="translate(471 162) scale(.77 1.12)"
        />
        <use
          href={"#" + name + "tree"}
          transform="translate(459 162) scale(.59 .75)"
        />
        <use
          href={"#" + name + "tree"}
          transform="translate(566 163) scale(1.1 1.5)"
        />
        <use href={"#" + name + "tree"} transform="translate(581 163)" />
      </g>
      <path
        d="M0 165V0H600V35Q554 42 554 94V171H486V102A78 78 0 0 0 330 102V165H275V97Q275 46 244 46Q213 46 213 97V168Z"
        fill={paint("rim")}
      />
      <path
        d="M0 170V0H600V26Q566 34 566 94V171H508V99A96 96 0 0 0 316 99V166H261V92Q261 34 226 34Q190 34 190 92V170Z"
        fill={paint("face")}
      />
      <path
        d="M305 165V98Q305 30 366 0M519 170V98Q519 30 458 0M269 165V90Q269 24 227 24"
        stroke="#cda0ea"
        strokeWidth="1"
        opacity=".46"
        fill="none"
      />
      <path
        d="M484 93H510V99H484ZM313 93H332V99H313ZM258 89H277V95H258ZM256 160H334V166H256ZM480 166H570V173H480Z"
        fill="#eac5db"
      />
      <path
        d="M507 93H570V99H507ZM258 89H317V95H258ZM255 160H315V166H255ZM509 166H571V173H509Z"
        fill="#221845"
      />
      <path
        d="M0 0H128V172H274L0 230ZM600 0H581V188H555V199H527V213H495V230H600Z"
        fill="#1a123f"
      />
      <path
        d="M581 188H600M555 199H600M527 213H600"
        fill="none"
        stroke="#987bc9"
        strokeWidth="1.5"
      />
    </svg>
  );
}
