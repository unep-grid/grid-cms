import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/** Editor UI strings. Content languages are separate (site config). */
const en = {
  "nav.dashboard": "Dashboard",
  "nav.content": "Content",
  "nav.media": "Media",
  "nav.site": "Live site",
  "login.title": "Sign in",
  "login.subtitle": "Access the editorial workspace",
  "login.sso": "Continue with GitLab",
  "login.github": "Continue with GitHub",
  "login.github.note":
    "Sign in with a member account of the GitHub editors team.",
  "login.error.unavailable":
    "Could not verify GitHub access. Please try again.",
  "login.note": "Your GitLab account must belong to the editors group.",
  "login.error.forbidden": "This account does not have editor access.",
  "login.error.state": "The sign-in link expired. Please try again.",
  "login.mock": "Demo mode: a mock GitLab lets you pick a test account.",
  "common.search": "Search…",
  "common.all": "All",
  "common.cancel": "Cancel",
  "common.save": "Save",
  "common.close": "Close",
  "common.delete": "Delete",
  "common.signout": "Sign out",
  "common.theme": "Toggle theme",
  "common.language": "Interface language",
  "common.loading": "Loading…",
  "dashboard.title": "Dashboard",
  "dashboard.subtitle": "What changed recently, and what still needs work.",
  "dashboard.recent": "Recent changes",
  "dashboard.missing": "Missing translations",
  "dashboard.drafts": "Drafts",
  "dashboard.none": "Nothing here.",
  "list.subtitle": "Create, edit and publish {{name}} in every language.",
  "list.new": "New",
  "list.title": "Title",
  "list.languages": "Languages",
  "list.status": "Status",
  "list.updated": "Updated",
  "list.empty": "No entries yet.",
  "list.type": "Type",
  "list.home": "Home",
  "list.homeSet": "Home page: {{title}}",
  "list.homeLabel": "Use as the home page",
  "type.page": "Page",
  "type.story": "Story",
  "type.embed": "Embed",
  "type.redirect": "Redirect",
  "type.page.hint": "Text and images, written in Markdown.",
  "type.story.hint": "Scenes on the globe, with views and data.",
  "type.embed.hint": "An app from an allowed host, in a frame.",
  "type.redirect.hint": "Sends visitors to another page or site.",
  "status.published": "Published",
  "status.draft": "Draft",
  "status.missing": "Missing",
  "new.title": "New entry",
  "new.description": "Start in one language; translations come next.",
  "new.field.title": "Title",
  "new.field.slug": "Slug (URL)",
  "new.create": "Create draft",
  "new.exists": "This slug is already used.",
  "new.field.type": "Type",
  "new.typeFixed": "The type cannot change once the page is created.",
  "editor.title": "Edit",
  "editor.preview": "Preview",
  "editor.hidePreview": "Hide preview",
  "editor.publish": "Save & publish",
  "editor.saveDraft": "Save draft",
  "editor.saving": "Saving…",
  "editor.unsaved": "Unsaved changes",
  "editor.saved": "All changes saved",
  "editor.addTranslation": "Add {{lang}} translation",
  "editor.removeTranslation": "Delete this translation",
  "editor.body": "Body",
  "editor.source": "Markdown",
  "editor.visual": "Visual",
  "editor.placeholder":
    "Write here… Use the toolbar for headings, lists, links and images.",
  "editor.details": "Details",
  "editor.history": "History",
  "editor.translations": "Translations",
  "editor.notTranslated": "Not translated yet",
  "editor.leave": "You have unsaved changes. Leave anyway?",
  "editor.conflict.title": "Someone else changed this entry",
  "editor.conflict.body":
    "{{paths}} changed since you opened it. Your text is kept below. Reload their version, or save yours on top of it.",
  "editor.conflict.reload": "Load their version",
  "editor.conflict.overwrite": "Save mine on top",
  "editor.issues": "Fix these fields before saving:",
  "editor.deleteConfirm":
    "Delete the {{lang}} version of this entry? It stays in the git history.",
  "editor.imageAlt": "Describe the image (alt text)",
  "toolbar.paragraph": "Paragraph",
  "toolbar.heading": "Heading {{level}}",
  "toolbar.bold": "Bold",
  "toolbar.italic": "Italic",
  "toolbar.strike": "Strikethrough",
  "toolbar.code": "Inline code",
  "toolbar.link": "Link",
  "toolbar.linkPrompt": "Link URL (empty removes the link)",
  "toolbar.bullet": "Bulleted list",
  "toolbar.ordered": "Numbered list",
  "toolbar.quote": "Quote",
  "toolbar.table": "Insert table",
  "toolbar.image": "Insert image or file",
  "toolbar.rule": "Divider",
  "toolbar.undo": "Undo",
  "toolbar.redo": "Redo",
  "preview.desktop": "Desktop",
  "preview.tablet": "Tablet",
  "preview.mobile": "Mobile",
  "preview.title": "Live preview",
  "preview.note": "Rendered with the site's own templates. Drafts included.",
  "build.building": "Publishing…",
  "build.live": "Live",
  "build.failed": "Build failed",
  "build.idle": "Idle",
  "build.view": "View on site",
  "media.title": "Media",
  "media.subtitle":
    "Images are converted to WebP, resized and stripped of location data on upload.",
  "media.drop": "Drag & drop images, PDF or GeoJSON files here",
  "media.browse": "or browse",
  "media.uploading": "Uploading {{name}}…",
  "media.uploaded": "{{name}} uploaded",
  "media.empty": "No media yet.",
  "media.copy": "Copy Markdown",
  "media.copied": "Copied",
  "media.alt": "Alt text",
  "media.insert": "Insert",
  "media.pick": "Pick an image",
  "media.pickAny": "Insert an image or a file",
  "media.dropImages": "Drag & drop images here (JPEG, PNG, WebP, AVIF, SVG)",
  "media.imagesOnly": "Only images are accepted here.",
  "media.linkText": "Link text",
  "preview.reload": "Reload preview",
  "media.reduced": "Reduced before upload: {{from}} → {{to}}",
  "story.edit": "Edit story",
  "story.title": "Story",
  "story.scenes": "Scenes",
  "story.views": "Views",
  "story.data": "Data",
  "story.addScene": "Add scene",
  "story.prelude": "Prelude",
  "story.preludeHint": "Opening scene, unnumbered. Prelude scenes come first.",
  "story.name": "Scene name",
  "story.layout": "Layout",
  "story.theme": "Theme",
  "story.view": "View",
  "story.noView": "No view",
  "story.poster": "Fallback image",
  "story.posterHint": "Shown without JS, without WebGL or with reduced motion.",
  "story.alt": "Image description",
  "story.caption": "Caption",
  "story.label": "Label",
  "story.heading": "Heading",
  "story.copy": "Text",
  "story.body": "Body",
  "story.otherBlocks":
    "{{count}} other blocks (widgets, legend): edit them as JSON",
  "story.sceneJson": "Scene as JSON",
  "story.apply": "Apply",
  "story.moveUp": "Move up",
  "story.moveDown": "Move down",
  "story.removeScene": "Remove scene",
  "story.qaOk": "Ready to publish",
  "story.qaBlocked": "This story can't be saved yet",
  "story.qaWarnings": "To check before publishing: {{count}}",
  "story.previewFailed": "The preview could not show the story: {{reason}}",
  "story.capture": "Capture from preview",
  "story.capturing": "Capturing…",
  "story.captured": "Fallback image captured from the preview",
  "story.captureFailed": "Could not capture the preview",
  "story.captureNoPreview": "Show the preview to capture a scene",
  "story.missingLocale": "{{where}}: no {{locale}} text",
  "story.missingPoster": "{{scene}}: view without fallback image",
  "story.valid": "Valid",
  "story.invalidJson": "Invalid JSON",
  "story.save": "Save story",
  "story.newFile": "New data file",
  "story.fileName": "File name (.json)",
  "story.notFound": "This story has no files yet.",
  "story.create": "Create the story",
  "story.preview": "Live preview",
  "story.previewNote":
    "The real story, rendered by the site. Data files: published versions.",
} as const;

export type MessageKey = keyof typeof en;

const fr: Record<MessageKey, string> = {
  "nav.dashboard": "Tableau de bord",
  "nav.content": "Contenu",
  "nav.media": "Médias",
  "nav.site": "Site en ligne",
  "login.title": "Connexion",
  "login.subtitle": "Accéder à l'espace éditorial",
  "login.sso": "Continuer avec GitLab",
  "login.github": "Continuer avec GitHub",
  "login.github.note":
    "Votre compte GitHub doit faire partie de l’équipe de rédaction.",
  "login.error.unavailable":
    "Impossible de vérifier les droits GitHub. Veuillez réessayer.",
  "login.note": "Votre compte GitLab doit appartenir au groupe des éditeurs.",
  "login.error.forbidden": "Ce compte ne dispose pas des droits de rédaction.",
  "login.error.state": "Le lien de connexion a expiré. Veuillez réessayer.",
  "login.mock":
    "Mode démo : un GitLab fictif permet de choisir un compte de test.",
  "common.search": "Rechercher…",
  "common.all": "Tous",
  "common.cancel": "Annuler",
  "common.save": "Enregistrer",
  "common.close": "Fermer",
  "common.delete": "Supprimer",
  "common.signout": "Se déconnecter",
  "common.theme": "Changer de thème",
  "common.language": "Langue de l'interface",
  "common.loading": "Chargement…",
  "dashboard.title": "Tableau de bord",
  "dashboard.subtitle": "Les derniers changements et ce qui reste à faire.",
  "dashboard.recent": "Modifications récentes",
  "dashboard.missing": "Traductions manquantes",
  "dashboard.drafts": "Brouillons",
  "dashboard.none": "Rien ici.",
  "list.subtitle":
    "Créer, modifier et publier : {{name}}, dans toutes les langues.",
  "list.new": "Nouveau",
  "list.title": "Titre",
  "list.languages": "Langues",
  "list.status": "Statut",
  "list.updated": "Modifié",
  "list.empty": "Aucune entrée pour l'instant.",
  "list.type": "Type",
  "list.home": "Accueil",
  "list.homeSet": "Page d'accueil : {{title}}",
  "list.homeLabel": "Utiliser comme page d'accueil",
  "type.page": "Page",
  "type.story": "Story",
  "type.embed": "Intégration",
  "type.redirect": "Redirection",
  "type.page.hint": "Texte et images, rédigés en Markdown.",
  "type.story.hint": "Des scènes sur le globe, avec vues et données.",
  "type.embed.hint": "Une application d'un hôte autorisé, dans un cadre.",
  "type.redirect.hint":
    "Envoie les visiteurs vers une autre page ou un autre site.",
  "status.published": "Publié",
  "status.draft": "Brouillon",
  "status.missing": "Manquant",
  "new.title": "Nouvelle entrée",
  "new.description": "Commencez dans une langue ; les traductions suivront.",
  "new.field.title": "Titre",
  "new.field.slug": "Identifiant (URL)",
  "new.create": "Créer le brouillon",
  "new.exists": "Cet identifiant est déjà utilisé.",
  "new.field.type": "Type",
  "new.typeFixed": "Le type ne peut plus changer une fois la page créée.",
  "editor.title": "Modifier",
  "editor.preview": "Aperçu",
  "editor.hidePreview": "Masquer l'aperçu",
  "editor.publish": "Enregistrer et publier",
  "editor.saveDraft": "Enregistrer le brouillon",
  "editor.saving": "Enregistrement…",
  "editor.unsaved": "Modifications non enregistrées",
  "editor.saved": "Tout est enregistré",
  "editor.addTranslation": "Ajouter la traduction {{lang}}",
  "editor.removeTranslation": "Supprimer cette traduction",
  "editor.body": "Texte",
  "editor.source": "Markdown",
  "editor.visual": "Visuel",
  "editor.placeholder":
    "Écrivez ici… La barre d'outils gère titres, listes, liens et images.",
  "editor.details": "Détails",
  "editor.history": "Historique",
  "editor.translations": "Traductions",
  "editor.notTranslated": "Pas encore traduit",
  "editor.leave":
    "Des modifications ne sont pas enregistrées. Quitter quand même ?",
  "editor.conflict.title": "Quelqu'un d'autre a modifié cette entrée",
  "editor.conflict.body":
    "{{paths}} a changé depuis l'ouverture. Votre texte est conservé ci-dessous. Chargez leur version, ou enregistrez la vôtre par-dessus.",
  "editor.conflict.reload": "Charger leur version",
  "editor.conflict.overwrite": "Enregistrer la mienne",
  "editor.issues": "Corrigez ces champs avant d'enregistrer :",
  "editor.deleteConfirm":
    "Supprimer la version {{lang}} de cette entrée ? Elle reste dans l'historique git.",
  "editor.imageAlt": "Décrire l'image (texte alternatif)",
  "toolbar.paragraph": "Paragraphe",
  "toolbar.heading": "Titre {{level}}",
  "toolbar.bold": "Gras",
  "toolbar.italic": "Italique",
  "toolbar.strike": "Barré",
  "toolbar.code": "Code",
  "toolbar.link": "Lien",
  "toolbar.linkPrompt": "URL du lien (vide pour retirer le lien)",
  "toolbar.bullet": "Liste à puces",
  "toolbar.ordered": "Liste numérotée",
  "toolbar.quote": "Citation",
  "toolbar.table": "Insérer un tableau",
  "toolbar.image": "Insérer une image ou un fichier",
  "toolbar.rule": "Séparateur",
  "toolbar.undo": "Annuler",
  "toolbar.redo": "Rétablir",
  "preview.desktop": "Ordinateur",
  "preview.tablet": "Tablette",
  "preview.mobile": "Mobile",
  "preview.title": "Aperçu en direct",
  "preview.note": "Rendu avec les gabarits du site. Brouillons inclus.",
  "build.building": "Publication…",
  "build.live": "En ligne",
  "build.failed": "Échec de la publication",
  "build.idle": "Inactif",
  "build.view": "Voir sur le site",
  "media.title": "Médias",
  "media.subtitle":
    "Les images sont converties en WebP, redimensionnées et privées de leur géolocalisation.",
  "media.drop": "Glissez-déposez images, PDF ou GeoJSON ici",
  "media.browse": "ou parcourir",
  "media.uploading": "Envoi de {{name}}…",
  "media.uploaded": "{{name}} envoyé",
  "media.empty": "Aucun média pour l'instant.",
  "media.copy": "Copier le Markdown",
  "media.copied": "Copié",
  "media.alt": "Texte alternatif",
  "media.insert": "Insérer",
  "media.pick": "Choisir une image",
  "media.pickAny": "Insérer une image ou un fichier",
  "media.dropImages":
    "Glissez-déposez des images ici (JPEG, PNG, WebP, AVIF, SVG)",
  "media.imagesOnly": "Seules les images sont acceptées ici.",
  "media.linkText": "Texte du lien",
  "preview.reload": "Recharger l'aperçu",
  "media.reduced": "Réduit avant l'envoi : {{from}} → {{to}}",
  "story.edit": "Modifier la story",
  "story.title": "Story",
  "story.scenes": "Scènes",
  "story.views": "Vues",
  "story.data": "Données",
  "story.addScene": "Ajouter une scène",
  "story.prelude": "Prélude",
  "story.preludeHint":
    "Scène d'ouverture, sans numéro. Les préludes viennent en premier.",
  "story.name": "Nom de la scène",
  "story.layout": "Mise en page",
  "story.theme": "Thème",
  "story.view": "Vue",
  "story.noView": "Aucune vue",
  "story.poster": "Image de repli",
  "story.posterHint":
    "Affichée sans JS, sans WebGL ou avec les animations réduites.",
  "story.alt": "Description de l'image",
  "story.caption": "Légende",
  "story.label": "Surtitre",
  "story.heading": "Titre",
  "story.copy": "Texte",
  "story.body": "Corps du texte",
  "story.otherBlocks":
    "{{count}} autres blocs (widgets, légende) : à modifier en JSON",
  "story.sceneJson": "Scène en JSON",
  "story.apply": "Appliquer",
  "story.moveUp": "Monter",
  "story.moveDown": "Descendre",
  "story.removeScene": "Supprimer la scène",
  "story.qaOk": "Prête à publier",
  "story.qaBlocked": "Cette story ne peut pas encore être enregistrée",
  "story.qaWarnings": "À vérifier avant publication : {{count}}",
  "story.previewFailed": "L'aperçu n'a pas pu afficher la story : {{reason}}",
  "story.capture": "Capturer depuis l'aperçu",
  "story.capturing": "Capture…",
  "story.captured": "Image de secours capturée depuis l'aperçu",
  "story.captureFailed": "La capture de l'aperçu a échoué",
  "story.captureNoPreview": "Affichez l'aperçu pour capturer une scène",
  "story.missingLocale": "{{where}} : pas de texte {{locale}}",
  "story.missingPoster": "{{scene}} : vue sans image de repli",
  "story.valid": "Valide",
  "story.invalidJson": "JSON invalide",
  "story.save": "Enregistrer la story",
  "story.newFile": "Nouveau fichier de données",
  "story.fileName": "Nom du fichier (.json)",
  "story.notFound": "Cette story n'a pas encore de fichiers.",
  "story.create": "Créer la story",
  "story.preview": "Aperçu en direct",
  "story.previewNote":
    "La vraie story, rendue par le site. Fichiers de données : versions publiées.",
};

const messages = { en, fr } as const;
export type UiLocale = keyof typeof messages;
export const UI_LOCALES: UiLocale[] = ["en", "fr"];

type Translate = (
  key: MessageKey,
  values?: Record<string, string | number>,
) => string;

const I18nContext = createContext<{
  locale: UiLocale;
  setLocale: (locale: UiLocale) => void;
  t: Translate;
}>({ locale: "en", setLocale: () => undefined, t: (key) => key });

function initialLocale(): UiLocale {
  try {
    const saved = localStorage.getItem("gridcms.locale");
    if (saved === "en" || saved === "fr") {
      return saved;
    }
  } catch {
    // storage unavailable
  }
  return navigator.language.startsWith("fr") ? "fr" : "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<UiLocale>(initialLocale);
  const value = useMemo(() => {
    const t: Translate = (key, values = {}) =>
      (messages[locale][key] ?? en[key]).replace(
        /\{\{(\w+)\}\}/g,
        (_, name: string) => String(values[name] ?? ""),
      );
    const setLocale = (next: UiLocale) => {
      setLocaleState(next);
      document.documentElement.lang = next;
      try {
        localStorage.setItem("gridcms.locale", next);
      } catch {
        // storage unavailable
      }
    };
    return { locale, setLocale, t };
  }, [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);

export function formatDate(
  value: string | Date | undefined,
  locale: string,
): string {
  if (!value) {
    return "";
  }
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
