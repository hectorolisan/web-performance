import type { Artifacts, Config } from "lighthouse";
import axeSpanish from "axe-core/locales/es.json";
import { Audit } from "lighthouse/core/audits/audit.js";
import type AuditTypes from "lighthouse/types/audit.js";

/**
 * Criteria of WCAG 2.2, levels A and AA: number, level, page of "Understanding WCAG 2.2" and name. W3C has no Spanish
 * translation of WCAG 2.2, so the names are ours.
 */
export const CRITERIA = [
  ["1.1.1", "A", "non-text-content", "Contenido no textual"],
  ["1.2.1", "A", "audio-only-and-video-only-prerecorded", "Solo audio y solo vídeo (grabado)"],
  ["1.2.2", "A", "captions-prerecorded", "Subtítulos (grabado)"],
  [
    "1.2.3",
    "A",
    "audio-description-or-media-alternative-prerecorded",
    "Audiodescripción o alternativa multimedia (grabado)",
  ],
  ["1.2.4", "AA", "captions-live", "Subtítulos (en directo)"],
  ["1.2.5", "AA", "audio-description-prerecorded", "Audiodescripción (grabado)"],
  ["1.3.1", "A", "info-and-relationships", "Información y relaciones"],
  ["1.3.2", "A", "meaningful-sequence", "Secuencia significativa"],
  ["1.3.3", "A", "sensory-characteristics", "Características sensoriales"],
  ["1.3.4", "AA", "orientation", "Orientación"],
  ["1.3.5", "AA", "identify-input-purpose", "Identificar el propósito de la entrada"],
  ["1.4.1", "A", "use-of-color", "Uso del color"],
  ["1.4.2", "A", "audio-control", "Control del audio"],
  ["1.4.3", "AA", "contrast-minimum", "Contraste (mínimo)"],
  ["1.4.4", "AA", "resize-text", "Cambio de tamaño del texto"],
  ["1.4.5", "AA", "images-of-text", "Imágenes de texto"],
  ["1.4.10", "AA", "reflow", "Reajuste del contenido"],
  ["1.4.11", "AA", "non-text-contrast", "Contraste no textual"],
  ["1.4.12", "AA", "text-spacing", "Espaciado del texto"],
  ["1.4.13", "AA", "content-on-hover-or-focus", "Contenido al pasar el puntero o recibir el foco"],
  ["2.1.1", "A", "keyboard", "Teclado"],
  ["2.1.2", "A", "no-keyboard-trap", "Sin trampas para el foco del teclado"],
  ["2.1.4", "A", "character-key-shortcuts", "Atajos con teclas de caracteres"],
  ["2.2.1", "A", "timing-adjustable", "Tiempo ajustable"],
  ["2.2.2", "A", "pause-stop-hide", "Pausar, detener, ocultar"],
  ["2.3.1", "A", "three-flashes-or-below-threshold", "Umbral de tres destellos o menos"],
  ["2.4.1", "A", "bypass-blocks", "Evitar bloques"],
  ["2.4.2", "A", "page-titled", "Página con título"],
  ["2.4.3", "A", "focus-order", "Orden del foco"],
  ["2.4.4", "A", "link-purpose-in-context", "Propósito de los enlaces (en contexto)"],
  ["2.4.5", "AA", "multiple-ways", "Múltiples vías"],
  ["2.4.6", "AA", "headings-and-labels", "Encabezados y etiquetas"],
  ["2.4.7", "AA", "focus-visible", "Foco visible"],
  ["2.4.11", "AA", "focus-not-obscured-minimum", "Foco no tapado (mínimo)"],
  ["2.5.1", "A", "pointer-gestures", "Gestos del puntero"],
  ["2.5.2", "A", "pointer-cancellation", "Cancelación del puntero"],
  ["2.5.3", "A", "label-in-name", "Etiqueta en el nombre"],
  ["2.5.4", "A", "motion-actuation", "Activación por movimiento"],
  ["2.5.7", "AA", "dragging-movements", "Movimientos de arrastre"],
  ["2.5.8", "AA", "target-size-minimum", "Tamaño del objetivo (mínimo)"],
  ["3.1.1", "A", "language-of-page", "Idioma de la página"],
  ["3.1.2", "AA", "language-of-parts", "Idioma de las partes"],
  ["3.2.1", "A", "on-focus", "Al recibir el foco"],
  ["3.2.2", "A", "on-input", "Al introducir datos"],
  ["3.2.3", "AA", "consistent-navigation", "Navegación coherente"],
  ["3.2.4", "AA", "consistent-identification", "Identificación coherente"],
  ["3.2.6", "A", "consistent-help", "Ayuda coherente"],
  ["3.3.1", "A", "error-identification", "Identificación de errores"],
  ["3.3.2", "A", "labels-or-instructions", "Etiquetas o instrucciones"],
  ["3.3.3", "AA", "error-suggestion", "Sugerencias ante errores"],
  ["3.3.4", "AA", "error-prevention-legal-financial-data", "Prevención de errores (legales, financieros, datos)"],
  ["3.3.7", "A", "redundant-entry", "Entrada redundante"],
  ["3.3.8", "AA", "accessible-authentication-minimum", "Autenticación accesible (mínimo)"],
  ["4.1.2", "A", "name-role-value", "Nombre, función, valor"],
  ["4.1.3", "AA", "status-messages", "Mensajes de estado"],
] as const;

const PRINCIPLES = { 1: "Perceptible", 2: "Operable", 3: "Comprensible", 4: "Robusto" };

export interface Rule {
  id: string;
  /** such as wcag143, for 1.4.3 */
  tags: string[];
  help?: string;
  nodes: { node: Artifacts.NodeDetails }[];
}

/** The artifact of Lighthouse with what vite/lighthouse.ts adds to it, so that axe only runs once. */
export interface AxeArtifact {
  violations: Rule[];
  /** axe could not decide */
  doubts: Rule[];
  passes: Pick<Rule, "id" | "tags">[];
}

const HELP: Record<string, { help?: string } | undefined> = axeSpanish.rules;
/** Enough to find the problem without making the report too big. */
const MAX_NODES = 30;

const toTable = (rules: Rule[]) =>
  Audit.makeTableDetails(
    [
      { key: "node", valueType: "node", label: "Elemento" },
      { key: "help", valueType: "text", label: "Comprobación" },
    ],
    rules.flatMap(({ id, help, nodes }) =>
      nodes
        .slice(0, MAX_NODES)
        .map(({ node }) => ({ node: Audit.makeNodeItem(node), help: HELP[id]?.help ?? help ?? id })),
    ),
  );

export function judge(number: string, { violations, doubts, passes }: AxeArtifact): AuditTypes.Product {
  const tag = `wcag${number.replaceAll(".", "")}`;
  // Lighthouse also runs experimental rules, but only for its own audits
  const about = <T extends Pick<Rule, "tags">>(rules: T[]) =>
    rules.filter(({ tags }) => tags.includes(tag) && !tags.includes("experimental"));
  const failed = about(violations);
  if (failed.length > 0) return { score: 0, details: toTable(failed) };
  const undecided = about(doubts);
  if (undecided.length > 0) return { score: null, scoreDisplayMode: "manual", details: toTable(undecided) };
  if (about(passes).length > 0) return { score: 1 };
  // no rule, or nothing on the page that the rules can check
  return { score: null, scoreDisplayMode: "manual" };
}

const auditId = (number: string) => `wcag-${number.replaceAll(".", "-")}`;

const createAudit = ([number, level, page, name]: (typeof CRITERIA)[number]) =>
  class extends Audit {
    static override get meta(): AuditTypes.Meta {
      const title = `${number} ${name}`;
      return {
        id: auditId(number),
        title,
        failureTitle: title,
        description: `Nivel ${level}. [Qué pide este criterio](https://www.w3.org/WAI/WCAG22/Understanding/${page}).`,
        requiredArtifacts: ["Accessibility"],
      };
    }

    static override audit(artifacts: Artifacts) {
      return judge(number, artifacts.Accessibility as unknown as AxeArtifact);
    }
  };

export const wcagConfig = {
  audits: CRITERIA.map((criterion) => ({ implementation: createAudit(criterion) })),
  groups: Object.fromEntries(Object.entries(PRINCIPLES).map(([id, title]) => [`wcag-${id}`, { title }])),
  categories: {
    wcag: {
      title: "WCAG 2.2",
      description:
        "Criterios de nivel A y AA de las [WCAG 2.2](https://www.w3.org/TR/WCAG22/). La nota solo cuenta los que se " +
        "pueden comprobar de forma automática, y aprobarlos no garantiza que se cumplan: revisa también los manuales.",
      manualDescription: "Una herramienta no puede decidir si se cumplen. Compruébalos a mano.",
      auditRefs: CRITERIA.map(([number]) => ({ id: auditId(number), weight: 1, group: `wcag-${number[0]}` })),
    },
  },
} satisfies Config;
