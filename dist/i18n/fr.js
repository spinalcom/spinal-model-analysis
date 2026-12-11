"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FR = exports.FR_CATEGORIES = void 0;
/** Description française partagée du paramètre updateDirectModificationDate. */
const UPDATE_DIRECT_MODIFICATION_DATE_FR = 'Si vrai, met aussi à jour node.info.directModificationDate avec l\'heure courante lors ' +
    'de la modification, afin que le BOS puisse détecter la modification directe (par défaut : faux).';
/** Descriptions françaises partagées des paramètres de lien de CREATE_NODE / LINK_NODES. */
const RELATION_NAME_FR = 'Nom de la relation du parent vers l\'enfant, par ex. « hasCustomNode » (correspondance exacte).';
const RELATION_TYPE_FR = 'PtrLst, LstPtr ou Ref. Laissez vide pour reprendre le type que le parent utilise déjà pour cette relation (sinon PtrLst).';
const CONTEXT_NAME_FR = 'Contexte dans lequel enregistrer le lien (par ex. « Spatial »), pour que l\'enfant apparaisse dans ' +
    'l\'arborescence de ce contexte dans le BOS. Laissez vide pour un lien simple, hors de tout contexte. Le ' +
    'parent doit être ce contexte ou lui appartenir. Un enfant déjà lié se voit ajouter le contexte sur son lien ' +
    'existant.';
/**
 * French translations for algorithm metadata, keyed by the stable algorithm name.
 *
 * Structure per entry: { label?, description?, inputs?: { <inputName>: fr },
 * parameters?: { <paramName>: fr } }. The algorithm `name` and the input/parameter
 * `name`s are stable identifiers and are NOT translated — only display text is.
 *
 * Any algorithm (or field) not listed here falls back to English via
 * localizeAlgorithm(), so the app never shows blanks. This bundle covers all
 * current algorithms; keep it in sync as algorithms are added or their English text
 * changes (translations lag the source until updated).
 */
/** French names of the catalog categories (see algorithms/catalog.ts), keyed by category id. */
exports.FR_CATEGORIES = {
    NODE: { label: 'Nœuds et graphe', description: 'Trouver des nœuds dans le graphe, lire leurs infos, en créer et les lier.' },
    NODE_ATTRIBUTES: { label: 'Attributs', description: 'Lire et écrire les attributs d\'un nœud.' },
    ENDPOINT: { label: 'Endpoints', description: 'Lire et écrire la valeur courante d\'un endpoint.' },
    TIMESERIES: { label: 'Séries temporelles', description: 'Récupérer, nettoyer, agréger et injecter des séries temporelles.' },
    PREDICTIVE: { label: 'Maintenance prédictive', description: 'Tendances, temps restant avant une limite, anomalies, et modèles qui apprennent le comportement normal d\'un équipement.' },
    ENERGY: { label: 'Énergie et économies (IPMVP)', description: 'Énergie par jour d\'un compteur, degrés-jours, et la mesure et vérification des économies : situation de référence, référence ajustée, énergie évitée, incertitude.' },
    NUMBER: { label: 'Nombres', description: 'Calculs et agrégations sur des nombres.' },
    BOOLEAN: { label: 'Logique et comparaison', description: 'Comparer des valeurs et combiner des conditions — les prédicats de IF et FILTER.' },
    TEXT: { label: 'Texte et conversion', description: 'Construire du texte à partir de valeurs et convertir entre types.' },
    LIST: { label: 'Listes', description: 'Construire, lire et transformer des listes.' },
    OBJECT: { label: 'Objets (JSON)', description: 'Construire et lire des objets — ex. une réponse JSON ou une ligne Excel.' },
    FLOW: { label: 'Flux et exécution', description: 'Boucles et conditions, et ce qui a déclenché l\'exécution.' },
    MACRO: { label: 'Macros', description: 'Des workflows définis une fois dans le BOS et appelés depuis n\'importe quelle analyse : le bloc qui en appelle une, et les blocs qui déclarent ses entrées et ses paramètres.' },
    TICKET: { label: 'Tickets', description: 'Créer des tickets et les faire avancer dans leur processus.' },
    EXCEL: { label: 'Excel', description: 'Lire un document Excel, ou en remplir un pour produire un rapport.' },
    COMMUNICATION: { label: 'Mail et réseau', description: 'Envoyer un mail, appeler un service externe, vérifier qu\'une machine répond.' },
    OTHER: { label: 'Autres', description: 'Blocs sans catégorie.' },
};
exports.FR = {
    // ── number ──
    COPY_FIRST_NUMBER: {
        label: 'Premier nombre',
        description: 'Renvoie le nombre en entrée, ou le premier élément d\'un tableau de nombres. Les chaînes numériques sont acceptées.',
        inputs: { numbers: 'Un ou plusieurs nombres (ou chaînes numériques) ; le premier est renvoyé.' },
    },
    SUM_NUMBERS: {
        label: 'Somme',
        description: 'Additionne tous les nombres reçus en entrée. Les chaînes numériques sont acceptées.',
        inputs: { numbers: 'Un ou plusieurs nombres (ou chaînes numériques) à additionner.' },
    },
    COMPACT_NUMBERS: {
        label: 'Compacter les nombres',
        description: 'Retire les valeurs nulles, indéfinies et non numériques d\'un tableau de nombres, ne renvoyant que les nombres valides. ' +
            'À placer entre un FOREACH (dont certains éléments peuvent manquer — par ex. des étages sans série temporelle) et ' +
            'SUM_NUMBERS / AVERAGE_NUMBERS / MIN_NUMBERS / MAX_NUMBERS afin que l\'agrégation se fasse sur les valeurs présentes. ' +
            'Les chaînes numériques sont conservées et converties en nombres.',
        inputs: { numbers: 'Une ou plusieurs valeurs ; les entrées nulles / indéfinies / non numériques sont supprimées.' },
    },
    SUBTRACT: {
        label: 'Soustraction',
        description: 'Soustrait les nombres dans l\'ordre à partir du tableau en entrée : input[0] − input[1] − … Requiert au moins deux nombres (ex. deux entrées [a, b] → a − b). Les chaînes numériques sont acceptées.',
        inputs: { numbers: 'Deux nombres ou plus (ou chaînes numériques) ; les suivants sont soustraits du premier.' },
    },
    RANDOM_NUMBER: {
        label: 'Nombre aléatoire',
        description: 'Génère un nombre aléatoire entre min et max. Aucune entrée requise. Par défaut un flottant dans [min, max). Mettez « integer » à vrai pour un entier aléatoire dans [min, max] inclus.',
        parameters: {
            min: 'Borne inférieure (incluse).',
            max: 'Borne supérieure (flottant : exclue ; entier : incluse).',
            integer: 'Si vrai, renvoie un entier dans [min, max] inclus au lieu d\'un flottant. Faux par défaut.',
        },
    },
    CONSTANT_NUMBER: {
        label: 'Nombre constant',
        description: 'Produit un nombre constant à partir du paramètre « value ». Ne prend aucune entrée — utile comme source numérique pour alimenter des blocs de calcul ou de comparaison.',
        parameters: { value: 'Le nombre constant à produire.' },
    },
    ADD_PARAM: {
        label: 'Additionner',
        description: 'Ajoute le paramètre « value » au nombre en entrée (entrée + value).',
        inputs: { number: 'Le nombre en entrée (ou chaîne numérique).' },
        parameters: { value: 'Le nombre à ajouter à l\'entrée.' },
    },
    SUBTRACT_PARAM: {
        label: 'Soustraire (par valeur)',
        description: 'Soustrait le paramètre « value » du nombre en entrée (entrée − value).',
        inputs: { number: 'Le nombre en entrée (ou chaîne numérique).' },
        parameters: { value: 'Le nombre à soustraire de l\'entrée.' },
    },
    MULTIPLY_PARAM: {
        label: 'Multiplier',
        description: 'Multiplie le nombre en entrée par le paramètre « value » (entrée × value).',
        inputs: { number: 'Le nombre en entrée (ou chaîne numérique).' },
        parameters: { value: 'Le nombre par lequel multiplier l\'entrée.' },
    },
    DIVIDE_PARAM: {
        label: 'Diviser',
        description: 'Divise le nombre en entrée par le paramètre « value » (entrée ÷ value). Lève une erreur si value vaut 0.',
        inputs: { number: 'Le nombre en entrée (ou chaîne numérique).' },
        parameters: { value: 'Le nombre par lequel diviser l\'entrée (ne doit pas être 0).' },
    },
    POLYNOMIAL: {
        label: 'Polynôme',
        description: 'Évalue un polynôme à la valeur d\'entrée x. Les coefficients sont fournis via le paramètre « coefficients », un tableau JSON par puissances croissantes : [c0, c1, c2, ...] → c0 + c1·x + c2·x² + … Les chaînes numériques sont acceptées pour x.',
        inputs: { x: 'La valeur de x où évaluer le polynôme.' },
        parameters: { coefficients: 'Tableau JSON des coefficients par puissances croissantes : [c0, c1, c2, ...] pour c0 + c1·x + c2·x² + …' },
    },
    AVERAGE_NUMBERS: {
        label: 'Moyenne',
        description: 'Renvoie la moyenne arithmétique des nombres reçus en entrée. Les chaînes numériques sont acceptées.',
        inputs: { numbers: 'Un ou plusieurs nombres (ou chaînes numériques) à moyenner.' },
    },
    MIN_NUMBERS: {
        label: 'Minimum',
        description: 'Renvoie le plus petit des nombres reçus en entrée. Les chaînes numériques sont acceptées.',
        inputs: { numbers: 'Un ou plusieurs nombres (ou chaînes numériques).' },
    },
    MAX_NUMBERS: {
        label: 'Maximum',
        description: 'Renvoie le plus grand des nombres reçus en entrée. Les chaînes numériques sont acceptées.',
        inputs: { numbers: 'Un ou plusieurs nombres (ou chaînes numériques).' },
    },
    ROUND: {
        label: 'Arrondir',
        description: 'Arrondit le nombre en entrée à « decimals » décimales (0 par défaut). Les chaînes numériques sont acceptées.',
        inputs: { number: 'Le nombre en entrée (ou chaîne numérique).' },
        parameters: { decimals: 'Nombre de décimales pour l\'arrondi (0 par défaut).' },
    },
    ABS: {
        label: 'Valeur absolue',
        description: 'Renvoie la valeur absolue du nombre en entrée. Les chaînes numériques sont acceptées.',
        inputs: { number: 'Le nombre en entrée (ou chaîne numérique).' },
    },
    CLAMP: {
        label: 'Borner',
        description: 'Contraint le nombre en entrée à l\'intervalle [min, max]. Les chaînes numériques sont acceptées.',
        inputs: { number: 'Le nombre en entrée (ou chaîne numérique).' },
        parameters: { min: 'Borne inférieure (incluse).', max: 'Borne supérieure (incluse).' },
    },
    // ── node ──
    FIRST_NODE: {
        label: 'Premier nœud',
        description: 'Renvoie le nœud en entrée, ou le premier nœud d\'un tableau de nœuds.',
        inputs: { nodes: 'Un nœud, ou une liste de nœuds (le premier est renvoyé).' },
    },
    MERGE_NODES: {
        label: 'Fusionner des nœuds',
        description: 'Fusionne plusieurs entrées de nœuds en un seul tableau de SpinalNode. Chaque entrée peut être un nœud ou un tableau de nœuds — elles sont aplaties (d\'un niveau) en une seule liste, dans l\'ordre des entrées. Utile pour combiner par exemple les enfants de deux relations différentes. Mettez « deduplicate » à vrai pour retirer les nœuds présents plusieurs fois (par id). Renvoie [] si rien n\'est câblé.',
        inputs: { nodes: 'Deux nœuds et/ou tableaux de nœuds ou plus à fusionner.' },
        parameters: { deduplicate: 'Si vrai, ne garde chaque nœud qu\'une fois (par id), en conservant la première occurrence. Faux par défaut (simple concaténation).' },
    },
    GET_CONTEXT: {
        label: 'Récupérer un contexte',
        description: 'Renvoie le contexte (SpinalContext) portant le nom donné dans le graphe. Ne prend aucune entrée — le contexte est recherché par le paramètre « name ». Lève une erreur si aucun contexte ne porte ce nom.',
        parameters: { name: 'Le nom du contexte à récupérer.' },
    },
    GET_NODE_SERVER_ID: {
        label: 'ID serveur du nœud',
        description: 'Renvoie l\'identifiant d\'un nœud.',
        inputs: { node: 'Le nœud dont on veut l\'identifiant serveur.' },
    },
    GET_NODE_BY_SERVER_ID: {
        label: 'Nœud par ID serveur',
        description: 'Renvoie le nœud portant l\'identifiant serveur donné — l\'inverse de GET_NODE_SERVER_ID. Donnez l\'identifiant dans le paramètre « serverId », ou câblez-le (un nombre ou un texte numérique, lu par ex. dans une cellule Excel ou un attribut). Un nœud déjà chargé par cet organe est renvoyé tout de suite ; sinon il est chargé depuis le hub. Pour une liste d\'identifiants, utilisez un FOREACH.',
        inputs: { serverId: 'Identifiant serveur dynamique, optionnel ; s\'il est câblé, il remplace le paramètre « serverId ».' },
        parameters: {
            serverId: 'Identifiant serveur du nœud (sauf si l\'entrée serverId est câblée).',
            ifNotFound: 'Que faire si aucun nœud ne porte cet identifiant : « error » (par défaut — le bloc échoue) ou « null » (renvoie null, pour qu\'EXISTS — par ex. dans un FILTER — puisse tester si quelque chose a été trouvé).',
        },
    },
    GET_NODE_INFO: {
        label: 'Info du nœud',
        description: 'Lit un champ de l\'info d\'un nœud : « name » (par défaut), « type », « id », « server_id » ou toute autre clé d\'info. Renvoie la valeur simple (chaîne / nombre / booléen), ou null si la clé est absente. Première étape habituelle d\'un prédicat sur un nœud — par ex. GET_NODE_INFO « type » → EQUALS_PARAM « geographicRoom », ou GET_NODE_INFO « name » → MATCHES_REGEX « ^Bureau ».',
        inputs: { node: 'Le nœud à lire.' },
        parameters: { property: 'Clé d\'info à lire (par défaut « name »).' },
    },
    SET_NODE_INFO: {
        label: 'Définir une info du nœud',
        description: 'Définit une propriété de l\'info d\'un nœud à une valeur d\'entrée dynamique. Prend 2 entrées : [nœud, valeur]. La clé de la propriété vient du paramètre « property ». Crée la propriété si elle n\'existe pas, sinon la met à jour en place (ex. renommer un nœud en définissant « name »). Ces propriétés d\'info sont celles sur lesquelles FILTER_NODE / FIND_NODE filtrent. Renvoie le nœud pour le chaînage. La propriété « id » est protégée et ne peut pas être modifiée.',
        inputs: {
            node: 'Le nœud dont on met à jour l\'info.',
            value: 'La valeur à affecter à la propriété d\'info.',
        },
        parameters: { property: 'La clé de la propriété d\'info à définir (ex. « name »).' },
    },
    SET_NODE_INFO_PARAM: {
        label: 'Définir une info du nœud (constante)',
        description: 'Définit une propriété de l\'info d\'un nœud à une valeur de paramètre statique. Prend 1 entrée : le nœud, et les paramètres « property » + « value ». Crée la propriété si elle n\'existe pas, sinon la met à jour en place (ex. renommer un nœud en définissant « name »). Ces propriétés d\'info sont celles sur lesquelles FILTER_NODE / FIND_NODE filtrent. Renvoie le nœud pour le chaînage. La propriété « id » est protégée et ne peut pas être modifiée.',
        inputs: { node: 'Le nœud dont on met à jour l\'info.' },
        parameters: {
            property: 'La clé de la propriété d\'info à définir (ex. « name »).',
            value: 'La valeur à affecter. Les chaînes numériques (« 42 ») et « true »/« false »/« null » sont converties dans leur type réel, si bien qu\'une nouvelle propriété numérique devient un Val (nombre). Utilisez SET_NODE_INFO (dynamique) si vous voulez que « 42 » reste du texte.',
        },
    },
    GET_NODE_CHILDREN: {
        label: 'Enfants du nœud',
        description: 'Renvoie les enfants d\'un nœud — ou de chaque nœud d\'une liste, fusionnés sans doublon. « regex » limite les relations suivies (par ex. les tickets de plusieurs étapes).',
        inputs: { node: 'Le nœud, ou la liste de nœuds, dont on veut les enfants.' },
        parameters: { regex: 'Motif regex sur le nom de la relation pour filtrer les enfants.' },
    },
    GET_NODE_PARENTS: {
        label: 'Parents du nœud',
        description: 'Renvoie les parents d\'un nœud — ou de chaque nœud d\'une liste, fusionnés sans doublon. « regex » limite les relations suivies.',
        inputs: { node: 'Le nœud, ou la liste de nœuds, dont on veut les parents.' },
        parameters: { regex: 'Motif regex sur le nom de la relation pour filtrer les parents.' },
    },
    FIND_IN_CONTEXT: {
        label: 'Chercher dans un contexte',
        description: 'Trouve tous les nœuds d\'un « type » donné — et/ou dont une propriété correspond à « regexFilter » — sous un nœud de départ, à toute profondeur, en ne suivant que les relations enregistrées dans un contexte (comme SpinalNode.findInContext). Par ex. tous les tickets d\'un contexte de tickets, les étapes d\'un processus, les pièces d\'un bâtiment dans le contexte spatial. Le nœud de départ lui-même n\'est pas renvoyé ; avec une liste de nœuds de départ, les résultats sont fusionnés sans doublon. Laissez « contextName » vide lorsque le nœud de départ est le contexte lui-même.',
        inputs: { start: 'Point de départ de la recherche : le contexte lui-même, ou un nœud (ou une liste de nœuds) du contexte.' },
        parameters: {
            type: 'Type de nœud à trouver, correspondance exacte (par ex. « SpinalSystemServiceTicketTypeTicket »).',
            filterProperty: 'Propriété d\'info testée par « regexFilter » (par défaut « name »).',
            regexFilter: 'Regex que la propriété doit satisfaire, par ex. « ^(?!Terminées$) » pour tous les noms sauf « Terminées ». Un nombre ou un booléen est comparé par son texte (par ex. « ^2$ » correspond à 2).',
            contextName: 'Contexte dans lequel chercher. Laissez vide lorsque le nœud de départ est le contexte lui-même.',
        },
        cost: {
            reason: 'parcourt tout le contexte sous le nœud de départ, à toute profondeur, et charge chaque nœud avant de filtrer',
            alternativeWhen: 'pour descendre de quelques niveaux connus (étages, pièces, équipements…) : il ne charge que les relations nommées, niveau par niveau, et filtre en chemin',
        },
    },
    GET_NODES_BY_PATH: {
        label: 'Suivre un chemin',
        description: 'Descend (ou remonte) plusieurs niveaux du graphe en un seul bloc, en suivant un chemin : une étape par ligne, chacune la relation à suivre et des filtres, par ex. « hasGeographicFloor [name ~ ^Étage 2$] » puis « hasGeographicRoom [type = geographicRoom] ». Remplace une chaîne de GET_NODE_CHILDREN / GET_NODE_CHILD / FILTER_NODE sans charger davantage : à chaque niveau, seules les relations nommées des nœuds retenus jusque-là sont chargées, et les filtres s\'appliquent avant d\'aller plus loin — contrairement à FIND_IN_CONTEXT, qui charge tout ce qui est sous le départ. Une relation s\'écrit par son nom exact, /regex/ ou * (toutes) ; « ^ » devant la remonte vers les parents. Filtres : [type = X], [<clé d\'info> = valeur], [clé != valeur], [clé ~ regex], [clé !~ regex], et [first] pour ne garder que le premier nœud de l\'étape. Avec une liste de nœuds de départ, les résultats sont fusionnés sans doublon.',
        inputs: { start: 'Le point de départ du chemin : un nœud ou une liste de nœuds (souvent $node).' },
        parameters: {
            path: 'Les étapes, une par ligne : la relation (nom exact, /regex/ ou *, « ^ » devant pour remonter vers les parents), puis des filtres entre crochets — par ex. « hasGeographicRoom [name ~ ^Bureau] [first] ».',
            output: '« all » (par défaut) : la liste des nœuds atteints par la dernière étape. « first » : le premier d\'entre eux, seul.',
            contextName: 'Ne suivre que les relations enregistrées dans ce contexte (par ex. « Spatial »). Laissez vide pour suivre les relations quel que soit leur contexte.',
            ifNotFound: 'Si le chemin n\'atteint rien : avec « all », une liste vide — ou « error » pour faire échouer le bloc ; avec « first », le bloc échoue — ou « null » pour renvoyer null (pour EXISTS).',
        },
    },
    GET_NODE_CHILD: {
        label: 'Trouver un enfant',
        description: 'Raccourci de GET_NODE_CHILDREN + FIND_NODE : renvoie le premier enfant du nœud dont une propriété correspond à une regex. « regex » limite les relations parcourues ; « filterProperty » (par défaut « name ») et « regexFilter » sélectionnent l\'enfant. Lève une erreur si aucun ne correspond, sauf si « ifNotFound » vaut « null ».',
        inputs: { node: 'Le nœud dont on parcourt les enfants.' },
        parameters: {
            regex: 'Regex optionnelle sur le nom de la relation pour limiter les enfants parcourus.',
            filterProperty: 'Propriété du nœud sur laquelle filtrer (par défaut « name »).',
            regexFilter: 'Regex que la valeur de la propriété doit satisfaire pour sélectionner l\'enfant. Un nombre ou un booléen est comparé par son texte (par ex. « ^2$ » correspond à 2).',
            ifNotFound: 'Que faire si rien ne correspond : « error » (par défaut — le bloc échoue) ou « null » (renvoie null, pour qu\'EXISTS — par ex. dans un FILTER — puisse tester si quelque chose a été trouvé).',
        },
    },
    GET_NODE_PARENT: {
        label: 'Trouver un parent',
        description: 'Raccourci de GET_NODE_PARENTS + FIND_NODE : renvoie le premier parent du nœud dont une propriété correspond à une regex. « regex » limite les relations parcourues ; « filterProperty » (par défaut « name ») et « regexFilter » sélectionnent le parent. Lève une erreur si aucun ne correspond, sauf si « ifNotFound » vaut « null ».',
        inputs: { node: 'Le nœud dont on parcourt les parents.' },
        parameters: {
            regex: 'Regex optionnelle sur le nom de la relation pour limiter les parents parcourus.',
            filterProperty: 'Propriété du nœud sur laquelle filtrer (par défaut « name »).',
            regexFilter: 'Regex que la valeur de la propriété doit satisfaire pour sélectionner le parent. Un nombre ou un booléen est comparé par son texte (par ex. « ^2$ » correspond à 2).',
            ifNotFound: 'Que faire si rien ne correspond : « error » (par défaut — le bloc échoue) ou « null » (renvoie null, pour qu\'EXISTS — par ex. dans un FILTER — puisse tester si quelque chose a été trouvé).',
        },
    },
    FILTER_NODE: {
        label: 'Filtrer des nœuds',
        description: 'Garde les nœuds dont la propriété d\'info « filterProperty » (comme « name ») correspond à la regex « regexFilter ». Un nombre ou un booléen est comparé par son texte. Renvoie une liste, vide si aucun ne correspond.',
        inputs: { nodes: 'Un nœud ou une liste de nœuds à filtrer.' },
        parameters: {
            filterProperty: 'Nom de la propriété d\'info (doit exister dans l\'info du nœud).',
            regexFilter: 'Motif regex de filtrage. Un nombre ou un booléen est comparé par son texte (par ex. « ^2$ » correspond à 2).',
        },
    },
    FIND_NODE: {
        label: 'Trouver un nœud',
        description: 'Renvoie le premier nœud correspondant aux critères donnés (comme FILTER_NODE mais renvoie un seul nœud). Échoue si aucun ne correspond, sauf si « ifNotFound » vaut « null ».',
        inputs: { nodes: 'Un nœud ou une liste de nœuds à parcourir.' },
        parameters: {
            filterProperty: 'Nom de la propriété d\'info (doit exister dans l\'info du nœud).',
            regexFilter: 'Motif regex de filtrage. Un nombre ou un booléen est comparé par son texte (par ex. « ^2$ » correspond à 2).',
            ifNotFound: 'Que faire si rien ne correspond : « error » (par défaut — le bloc échoue) ou « null » (renvoie null, pour qu\'EXISTS — par ex. dans un FILTER — puisse tester si quelque chose a été trouvé).',
        },
    },
    ENDPOINT_NODE_CURRENT_VALUE: {
        label: 'Valeur courante d\'un endpoint',
        description: 'Pour un nœud représentant un endpoint, renvoie la valeur courante. Quand l\'analyse est ' +
            'rejouée à une heure passée, renvoie la valeur qu\'avait l\'endpoint à cette heure-là, tirée de son historique.',
        inputs: { endpoint: 'Le nœud endpoint dont on lit la valeur courante.' },
    },
    ENDPOINT_NODE_CURRENT_VALUE_MODEL: {
        label: 'Valeur courante d\'un endpoint (modèle)',
        description: 'Pour un nœud représentant un endpoint, renvoie le MODÈLE de la valeur courante (et non la valeur primitive), sur lequel on peut se lier. Un déclencheur COV peut nommer ce bloc (blockRef) pour réagir aux changements de valeur ; nommer directement le bloc qui donne l\'endpoint suffit aussi.',
        inputs: { endpoint: 'Le nœud endpoint dont on veut le modèle de valeur courante.' },
    },
    SET_ENDPOINT_VALUE: {
        label: 'Définir la valeur d\'un endpoint',
        description: 'Définit la valeur courante d\'un nœud endpoint. Prend 2 entrées : [nœud endpoint, valeur]. Renvoie la valeur affectée.',
        inputs: { endpoint: 'Le nœud endpoint à mettre à jour.', value: 'La valeur à affecter à l\'endpoint.' },
        parameters: { updateDirectModificationDate: UPDATE_DIRECT_MODIFICATION_DATE_FR },
    },
    SET_ENDPOINT_VALUE_PARAM: {
        label: 'Définir la valeur d\'un endpoint (constante)',
        description: 'Définit la valeur courante d\'un nœud endpoint à une valeur de paramètre statique. Prend 1 entrée : le nœud endpoint, et un paramètre « value ». Renvoie la valeur affectée.',
        inputs: { endpoint: 'Le nœud endpoint à mettre à jour.' },
        parameters: {
            value: 'La valeur à affecter (chaîne, nombre ou booléen).',
            updateDirectModificationDate: UPDATE_DIRECT_MODIFICATION_DATE_FR,
        },
    },
    CREATE_NODE: {
        label: 'Créer un nœud',
        description: 'Crée un nœud et le lie sous un nœud parent — un nœud qui n\'est lié à rien dans le graphe n\'est jamais sauvegardé, la création l\'attache donc toujours. Indiquez son « name » (ou câblez un nom dynamique, par ex. depuis FORMAT_STRING), son « type », et la relation « relationName » du parent vers lui. Les analytiques se ré-exécutent à chaque déclenchement : par défaut, un enfant de même nom et de même type déjà présent sous cette relation est réutilisé au lieu de créer un doublon (voir « ifExists »). Renseignez « contextName » pour enregistrer le lien dans un contexte, afin que le nœud apparaisse dans l\'arborescence de ce contexte dans le BOS ; laissez-le vide pour un lien simple. Renvoie le nœud — nouveau ou réutilisé — pour enchaîner (SET_NODE_INFO_PARAM, SET_ATTRIBUTE_PARAM, LINK_NODES, …).',
        inputs: {
            parent: 'Le nœud sous lequel le nouveau nœud est lié.',
            name: 'Nom dynamique optionnel ; lorsqu\'il est câblé, il remplace le paramètre « name ».',
        },
        parameters: {
            name: 'Nom du nœud (sauf si l\'entrée de nom est câblée).',
            type: 'Type du nœud, par ex. « geographicRoomGroup » ou un type personnalisé.',
            relationName: RELATION_NAME_FR,
            relationType: RELATION_TYPE_FR,
            contextName: CONTEXT_NAME_FR,
            ifExists: 'Si un enfant de même nom et de même type existe déjà sous la relation : « reuse » (par défaut — le renvoyer), « error » (échouer) ou « allow » (en créer un autre malgré tout).',
        },
    },
    LINK_NODES: {
        label: 'Lier des nœuds',
        description: 'Lie un nœud enfant — ou chaque nœud d\'une liste — sous un nœud parent via la relation « relationName » (par ex. placer dans un groupe les pièces retenues par un FILTER). Idempotent : un enfant déjà lié par cette relation n\'est pas lié à nouveau, ré-exécuter l\'analytique n\'échoue donc jamais et ne crée pas de doublon. Renseignez « contextName » pour enregistrer les liens dans un contexte, afin que les enfants apparaissent dans son arborescence dans le BOS ; laissez-le vide pour des liens simples. Refuse de lier un nœud à lui-même, ou sous son propre enfant via la même relation (un cycle). Un nœud déjà lié ailleurs y reste lié — pour le déplacer, voir UNLINK_NODES. Prend 2 entrées : [parent, enfant(s)] ; renvoie l\'entrée enfant inchangée, pour enchaîner.',
        inputs: {
            parent: 'Le nœud sous lequel lier.',
            child: 'Le nœud, ou la liste de nœuds, à lier sous le parent.',
        },
        parameters: {
            relationName: RELATION_NAME_FR,
            relationType: RELATION_TYPE_FR,
            contextName: CONTEXT_NAME_FR,
        },
    },
    UNLINK_NODES: {
        label: 'Délier des nœuds',
        description: 'Délie un nœud enfant — ou chaque nœud d\'une liste — d\'un nœud parent, ou de chaque nœud d\'une liste de parents, via la relation « relationName » : l\'inverse de LINK_NODES. Seul le lien est retiré ; les nœuds, leurs autres liens et leurs enfants restent — mais un nœud délié de son seul parent n\'est plus lié à rien, et le BOS ne l\'affiche plus. Idempotent : un enfant qui n\'est pas lié sous un parent est laissé tel quel, ré-exécuter l\'analytique n\'échoue donc jamais. Pour DÉPLACER un nœud — par ex. un équipement vers un autre groupe de sa catégorie, ce que le service de groupes du BOS fait de lui-même mais pas une analytique — liez-le sous son nouveau parent avec LINK_NODES, et câblez ici les autres candidats comme parent (par ex. tous les groupes de la catégorie : GET_NODE_CHILDREN avec la regex « ^hasGroup$ ») et le nouveau parent dans « keep » : il n\'en est jamais délié, quel que soit l\'ordre d\'exécution des deux blocs. Un parent ou un enfant null (une recherche qui n\'a rien trouvé, avec « ifNotFound » à « null ») ne délie rien. Prend 2 ou 3 entrées : [parent(s), enfant(s), keep] ; renvoie l\'entrée enfant inchangée, pour enchaîner.',
        inputs: {
            parent: 'Le nœud dont délier — ou une liste de nœuds : l\'enfant est délié de chacun de ceux qui le portent.',
            child: 'Le nœud, ou la liste de nœuds, à délier.',
            keep: 'Le ou les parents dont ne jamais délier, même câblés comme parent — typiquement le nouveau parent donné à LINK_NODES, pour déplacer un nœud. Entrée facultative : laissez-la non reliée pour n\'en garder aucun.',
        },
        parameters: {
            relationName: RELATION_NAME_FR,
            relationType: 'Ne délier que via ce type de relation : PtrLst, LstPtr ou Ref. Laissez vide pour tous les types (le cas habituel).',
        },
    },
    SHARE_VALUE: {
        label: 'Partager une valeur',
        description: 'Fait porter à deux nœuds la MÊME valeur au lieu de deux copies : la propriété de la cible devient celle de la source, si bien qu\'une écriture sur l\'un des deux nœuds — par une analytique, le BOS ou un connecteur — apparaît aussitôt sur les deux, sans rien ré-exécuter (par ex. un nœud créé sous une pièce qui partage le « element.currentValue » d\'un endpoint, ou deux nœuds qui partagent un attribut). Désignez la valeur avec « sourceProperty » : « element.<clé> », « attr.<Catégorie>.<Label> » ou « info.<clé> » ; elle arrive au même endroit sur la cible, sauf si « targetProperty » en indique un autre, et cet endroit est créé s\'il manque. La valeur propre de la cible à cet endroit est remplacée — à faire de préférence juste après CREATE_NODE, avant que quoi que ce soit n\'observe la cible. Un attribut ne peut partager qu\'une valeur texte. Ré-exécuter le bloc ne change rien. Prend 2 entrées : [source, cible] ; renvoie le nœud cible, pour enchaîner.',
        inputs: {
            source: 'Le nœud qui possède la valeur — elle est conservée telle quelle.',
            target: 'Le nœud qui reçoit la valeur partagée — sa propre valeur à cet endroit est remplacée.',
        },
        parameters: {
            sourceProperty: 'La valeur à partager, sur le nœud source : « element.currentValue » (la valeur d\'un endpoint), « attr.<Catégorie>.<Label> » (un attribut) ou « info.<clé> » (une propriété d\'info, par ex. « info.name »).',
            targetProperty: 'Où placer la valeur sur le nœud cible, sous la même forme. Laissez vide pour reprendre le même endroit que sur la source.',
        },
    },
    // ── node attributes ──
    GET_ATTRIBUTE: {
        label: 'Lire un attribut',
        description: 'Renvoie la valeur d\'un attribut d\'un nœud, identifié par sa catégorie et son libellé.',
        inputs: { node: 'Le nœud dont on lit l\'attribut.' },
        parameters: { categoryName: 'Nom de la catégorie de l\'attribut.', label: 'Libellé de l\'attribut.' },
    },
    SET_ATTRIBUTE: {
        label: 'Définir un attribut',
        description: 'Définit un attribut sur un nœud par catégorie et libellé. Peut le créer ou seulement le mettre à jour selon le paramètre createIfNotExist.',
        inputs: { node: 'Le nœud sur lequel définir l\'attribut.', value: 'La valeur à affecter à l\'attribut.' },
        parameters: {
            categoryName: 'Nom de la catégorie de l\'attribut.',
            label: 'Libellé de l\'attribut.',
            createIfNotExist: 'Si vrai, crée l\'attribut s\'il n\'existe pas. Si faux, met seulement à jour les attributs existants (par défaut : vrai).',
            updateDirectModificationDate: UPDATE_DIRECT_MODIFICATION_DATE_FR,
        },
    },
    SET_ATTRIBUTE_PARAM: {
        label: 'Définir un attribut (constante)',
        description: 'Définit un attribut sur un nœud à partir d\'une valeur de paramètre statique. Peut le créer ou seulement le mettre à jour selon le paramètre createIfNotExist.',
        inputs: { node: 'Le nœud sur lequel définir l\'attribut.' },
        parameters: {
            categoryName: 'Nom de la catégorie de l\'attribut.',
            label: 'Libellé de l\'attribut.',
            value: 'La valeur à affecter.',
            createIfNotExist: 'Si vrai, crée l\'attribut s\'il n\'existe pas. Si faux, met seulement à jour les attributs existants (par défaut : vrai).',
            updateDirectModificationDate: UPDATE_DIRECT_MODIFICATION_DATE_FR,
        },
    },
    GET_ALL_ATTRIBUTES: {
        label: 'Lire tous les attributs',
        description: 'Renvoie tous les attributs d\'un nœud pour une catégorie donnée, sous forme de chaîne.',
        inputs: { node: 'Le nœud dont on veut les attributs.' },
        parameters: { categoryName: 'Nom de la catégorie d\'attributs.' },
    },
    GET_ATTRIBUTE_MODEL: {
        label: 'Lire un attribut (modèle)',
        description: 'Renvoie le modèle SpinalAttribute d\'un nœud par catégorie et libellé. Un déclencheur COV peut nommer ce bloc (blockRef) pour réagir aux changements de l\'attribut.',
        inputs: { node: 'Le nœud dont on lit le modèle d\'attribut.' },
        parameters: { categoryName: 'Nom de la catégorie de l\'attribut.', label: 'Libellé de l\'attribut.' },
    },
    GET_ALL_ATTRIBUTE_MODELS: {
        label: 'Lire tous les attributs (modèles)',
        description: 'Renvoie tous les modèles SpinalAttribute d\'un nœud pour une catégorie donnée. Utile pour se lier à leurs changements (onChange).',
        inputs: { node: 'Le nœud dont on veut les modèles d\'attributs.' },
        parameters: { categoryName: 'Nom de la catégorie d\'attributs.' },
    },
    // ── flow control ──
    DELAY: {
        label: 'Délai',
        description: 'Attend la durée indiquée puis renvoie son entrée inchangée. Utile pour cadencer un workflow, limiter le débit des appels, ou séquencer un bloc en aval pour qu\'il s\'exécute après un délai (le bloc en aval dépend de la sortie de ce bloc). La durée est plafonnée à 300000 ms pour ne pas bloquer le moteur.',
        inputs: { value: 'Une valeur quelconque ; renvoyée inchangée après le délai.' },
        parameters: { durationMs: 'Durée d\'attente avant de renvoyer, en millisecondes (plafonnée à 300000).' },
    },
    IF: {
        label: 'Si / Sinon',
        description: 'Bloc de branchement conditionnel. Prend un prédicat booléen en inputs[0] et exécute thenWorkflow si vrai, elseWorkflow si faux ; le résultat « outputRef » de la branche choisie devient la sortie du bloc (undefined si la branche correspondante n\'est pas définie). Les branches héritent du contexte environnant : elles peuvent lire par référence tout bloc calculé avant le IF et l\'élément de tout FOREACH / FILTER englobant — il n\'y a pas de mécanisme de charge utile séparé. Géré par l\'exécuteur du DAG — ce run() n\'est jamais appelé directement.',
        inputs: {
            predicate: 'Booléen décidant quelle branche s\'exécute (then/else).',
            payload: 'Réservé — actuellement ignoré par l\'exécuteur. Les branches lisent le contexte environnant par référence.',
        },
    },
    LOG: {
        label: 'Journaliser',
        description: 'Écrit son entrée dans la console (toujours, indépendamment de ADVANCED_LOGGING) et la renvoie inchangée — une sonde transparente à insérer n\'importe où dans un workflow pour inspecter une valeur. Les chaînes sont écrites telles quelles ; les autres valeurs sont converties en texte (les objets en JSON). Un paramètre « prefix » optionnel étiquette la ligne pour savoir quel bloc LOG l\'a produite.',
        inputs: { value: 'La valeur à journaliser (typiquement une chaîne) ; renvoyée inchangée.' },
        parameters: { prefix: 'Étiquette optionnelle ajoutée en tête de la ligne (« [LOG] » par défaut).' },
    },
    // ── register / execution context ──
    CURRENT_NODE: {
        label: 'Nœud de travail courant',
        description: 'Renvoie le nœud de travail courant depuis le contexte d\'exécution. Utilisé comme bloc racine/source pour injecter le nœud de travail dans le DAG.',
    },
    GET_EXECUTION_REFERENCE_TIME: {
        label: 'Temps de référence de l\'exécution',
        description: 'Renvoie le temps de référence de l\'exécution (ms epoch) depuis le contexte d\'exécution. Utile pour des opérations de série temporelle (push/fetch) déterministes.',
    },
    GET_CURRENT_DATE: {
        label: 'Date actuelle',
        description: 'Renvoie la date et l\'heure actuelles (ms epoch).',
    },
    GET_EXECUTION_TRIGGER_TYPE: {
        label: 'Type de déclencheur',
        description: 'Renvoie le type de déclencheur ayant initié cette exécution (ex. INTERVAL_TIME, CRON, COV).',
    },
    GET_EXECUTION_TRIGGER_ID: {
        label: 'ID du déclencheur',
        description: 'Renvoie l\'identifiant optionnel du déclencheur (ex. Trigger1) ayant initié cette exécution.',
    },
    GET_EXECUTION_TRIGGER_BLOCK: {
        label: 'Bloc du déclencheur',
        description: 'Pour les exécutions COV, renvoie la ref du bloc dont la valeur a changé (le blockRef du déclencheur, ou « $node » pour le nœud de travail). Permet de savoir quel déclencheur COV a lancé le run, comme son id.',
    },
    GET_EXECUTION_TRIGGER_INPUT_REGISTER: {
        label: 'Registre d\'entrée du déclencheur',
        description: 'Pour les exécutions COV d\'une analyse enregistrée avant la 3.11.0, renvoie le nom du registre d\'entrée qui a été lié (ex. I0).',
    },
    GET_EXECUTION_TRIGGER_THRESHOLD: {
        label: 'Seuil du déclencheur',
        description: 'Pour les exécutions COV avec bande morte, renvoie la valeur du seuil.',
    },
    SET_INPUT_REGISTER: {
        label: 'Définir un registre d\'entrée',
        description: 'Transmet la valeur d\'entrée inchangée. L\'exécuteur du DAG utilise la propriété registerAs du bloc pour stocker cette valeur comme variable nommée (ex. I0, I1), réutilisable plus tard dans le workflow d\'exécution.',
        inputs: { value: 'La valeur à enregistrer sous le nom registerAs du bloc.' },
    },
    FETCH_INPUT_REGISTER: {
        label: 'Récupérer un registre d\'entrée',
        description: 'Récupère une variable d\'entrée nommée (ex. I0, I1) définie durant le workflow d\'entrée. Géré par l\'exécuteur du DAG — la fonction run() n\'est jamais appelée directement.',
        parameters: { registerName: 'Nom du registre à récupérer (ex. I0).' },
    },
    ELEMENT: {
        label: 'Élément',
        description: 'Bloc source des sous-workflows FOREACH. Injecte l\'élément courant du tableau. L\'exécuteur du DAG fournit la valeur — ce run() n\'est jamais appelé directement.',
    },
    FOREACH: {
        label: 'Pour chaque',
        description: 'Bloc d\'ordre supérieur qui prend un tableau en entrée et exécute son sous-workflow une fois par élément, l\'élément courant étant accessible aux sous-blocs sous le nom « itemRef » du bloc. Le résultat « outputRef » de chaque élément est rassemblé dans le tableau de sortie (même longueur et même ordre que l\'entrée). Les itérations s\'exécutent une à la fois sauf si la « concurrency » du bloc opte pour BOUNDED / FULL. Géré par l\'exécuteur du DAG — ce run() n\'est jamais appelé directement.',
        inputs: { items: 'Le tableau à parcourir.' },
    },
    FILTER: {
        label: 'Filtrer',
        description: 'Conserve les éléments d\'un tableau en entrée pour lesquels un sous-workflow prédicat renvoie vrai. Comme FOREACH, le sous-workflow s\'exécute une fois par élément (accessible sous le nom « itemRef » du bloc), mais son bloc « outputRef » doit produire un booléen : la sortie est le sous-ensemble des éléments d\'ENTRÉE — pas les résultats du prédicat — dans l\'ordre d\'entrée. N\'importe quel test peut servir de prédicat (comparaison sur une valeur lue, vérification d\'attribut…), ce que l\'expression régulière de FILTER_NODE ne peut pas exprimer. Supporte la même « concurrency » que FOREACH. Géré par l\'exécuteur du DAG — ce run() n\'est jamais appelé directement.',
        inputs: { items: 'Le tableau à filtrer.' },
    },
    // ── boolean ──
    GREATER_THAN: {
        label: 'Supérieur à',
        description: 'Renvoie vrai si le nombre en entrée est strictement supérieur au paramètre seuil.',
        inputs: { value: 'La valeur comparée au seuil.' },
        parameters: { threshold: 'La valeur du seuil.' },
    },
    LESS_THAN: {
        label: 'Inférieur à',
        description: 'Renvoie vrai si le nombre en entrée est strictement inférieur au paramètre seuil.',
        inputs: { value: 'La valeur comparée au seuil.' },
        parameters: { threshold: 'La valeur du seuil.' },
    },
    BETWEEN: {
        label: 'Entre',
        description: 'Renvoie vrai si le nombre en entrée est dans [min, max] (bornes incluses).',
        inputs: { value: 'La valeur testée par rapport à l\'intervalle [min, max].' },
        parameters: { min: 'Borne inférieure (incluse).', max: 'Borne supérieure (incluse).' },
    },
    NOT_BETWEEN: {
        label: 'Hors de',
        description: 'Renvoie vrai si le nombre en entrée est en dehors de [min, max] (hors de l\'intervalle).',
        inputs: { value: 'La valeur testée par rapport à l\'intervalle [min, max].' },
        parameters: { min: 'Borne inférieure.', max: 'Borne supérieure.' },
    },
    DIFFERENCE_THRESHOLD: {
        label: 'Écart dépassé',
        description: 'Prend deux nombres en entrée et renvoie vrai si l\'écart absolu dépasse le seuil.',
        inputs: { a: 'Première valeur.', b: 'Seconde valeur.' },
        parameters: { threshold: 'Écart absolu maximal autorisé.' },
    },
    AND: {
        label: 'ET',
        description: 'ET logique : renvoie vrai seulement si toutes les entrées booléennes sont vraies. Accepte un booléen unique ou un tableau de booléens.',
        inputs: { values: 'Un ou plusieurs booléens ; vrai seulement s\'ils sont tous vrais.' },
    },
    OR: {
        label: 'OU',
        description: 'OU logique : renvoie vrai si au moins une entrée booléenne est vraie. Accepte un booléen unique ou un tableau de booléens.',
        inputs: { values: 'Un ou plusieurs booléens ; vrai si au moins un est vrai.' },
    },
    NOT: {
        label: 'NON',
        description: 'NON logique : inverse un booléen en entrée.',
        inputs: { value: 'Le booléen à inverser.' },
    },
    EXISTS: {
        label: 'Existe',
        description: 'Renvoie vrai lorsque l\'entrée contient une valeur : faux pour null / undefined, un tableau vide ou une chaîne vide, vrai pour tout le reste (y compris 0 et false). Le prédicat « a-t-on trouvé quelque chose ? » — à associer à une recherche configurée pour renvoyer null au lieu d\'échouer (GET_NODE_PARENT / GET_NODE_CHILD / FIND_NODE avec « ifNotFound » à « null »), par ex. dans un FILTER pour ne garder que les pièces dont un groupe parent s\'appelle « Bureaux ».',
        inputs: { value: 'La valeur à tester.' },
    },
    EQUALS: {
        label: 'Égal',
        description: 'Renvoie vrai si ses deux entrées sont égales. Les nombres et chaînes numériques se comparent numériquement (5 égale « 5 »), les nœuds par identifiant, tout le reste comme du texte — activez « ignoreCase » pour ignorer la casse ; null / undefined ne sont égaux qu\'entre eux. Pour comparer à une valeur fixe, utilisez EQUALS_PARAM.',
        inputs: { a: 'Première valeur.', b: 'Seconde valeur.' },
        parameters: { ignoreCase: 'Comparer le texte sans tenir compte de la casse (par défaut false).' },
    },
    EQUALS_PARAM: {
        label: 'Égal à (valeur)',
        description: 'Renvoie vrai si l\'entrée est égale au paramètre « expected », selon les règles de EQUALS (numérique si les deux sont des nombres, nœuds par identifiant, sinon texte ; « ignoreCase » optionnel). Le prédicat habituel après GET_NODE_INFO — par ex. type égal à « geographicRoom ».',
        inputs: { value: 'La valeur à comparer.' },
        parameters: {
            expected: 'La valeur de référence.',
            ignoreCase: 'Comparer le texte sans tenir compte de la casse (par défaut false).',
        },
    },
    MATCHES_REGEX: {
        label: 'Correspond à une regex',
        description: 'Renvoie vrai si le texte en entrée correspond à l\'expression régulière « pattern » (« flags » optionnels, par ex. « i » pour ignorer la casse). Les nombres et booléens sont testés comme du texte ; null / undefined ne correspondent jamais. Pour un nœud, lisez d\'abord le champ à tester avec GET_NODE_INFO.',
        inputs: { text: 'Le texte à tester.' },
        parameters: {
            pattern: 'L\'expression régulière, par ex. « ^Bureau ».',
            flags: 'Options de regex optionnelles, par ex. « i ».',
        },
    },
    // ── conversion ──
    PARSE_NUMBER: {
        label: 'Convertir en nombre',
        description: 'Analyse un nombre à partir d\'une chaîne en entrée. Lève une erreur si la chaîne ne peut pas être convertie en nombre valide.',
        inputs: { value: 'La chaîne à convertir en nombre.' },
    },
    BOOLEAN_TO_NUMBER: {
        label: 'Booléen vers nombre',
        description: 'Convertit un booléen en nombre : vrai → 1, faux → 0.',
        inputs: { value: 'Le booléen à convertir.' },
    },
    NUMBER_TO_BOOLEAN: {
        label: 'Nombre vers booléen',
        description: 'Convertit un nombre en booléen : 0 → faux, toute autre valeur → vrai.',
        inputs: { value: 'Le nombre à convertir.' },
    },
    // ── object ──
    CREATE_OBJECT: {
        label: 'Créer un objet',
        description: 'Crée un nouvel objet à partir d\'un paramètre chaîne JSON, ou un objet vide si aucun n\'est fourni.',
        parameters: { json: 'Chaîne JSON optionnelle pour initialiser l\'objet.' },
    },
    GET_PROPERTY: {
        label: 'Lire une propriété',
        description: 'Récupère la valeur d\'une propriété d\'un objet par clé — un objet réel (ex. une ligne de GET_EXCEL_ROWS), dont les valeurs gardent leur type (nombres, dates, …), ou une chaîne d\'objet JSON, dont les valeurs sont renvoyées en chaînes. La notation par points atteint les propriétés imbriquées (« a.b.c »), sauf si l\'objet possède la clé telle qu\'écrite (ex. une colonne Excel « Réf. client »).',
        inputs: { object: 'L\'objet, ou une chaîne d\'objet JSON, à lire.' },
        parameters: { key: 'La clé de la propriété (notation par points pour l\'accès imbriqué).' },
    },
    SET_PROPERTY: {
        label: 'Définir une propriété',
        description: 'Définit une propriété sur un objet JSON (chaîne). Prend l\'objet en entrée sous forme de chaîne JSON. Gère les clés imbriquées avec la notation par points.',
        inputs: { object: 'L\'objet JSON (chaîne JSON) sur lequel opérer.' },
        parameters: {
            key: 'La clé de la propriété (notation par points pour l\'accès imbriqué).',
            value: 'La valeur à affecter (analysée en JSON si possible).',
        },
    },
    SET_PROPERTY_DYNAMIC: {
        label: 'Définir une propriété (dynamique)',
        description: 'Définit une propriété sur un objet JSON (chaîne) à partir d\'une valeur d\'entrée dynamique. Prend 2 entrées : [chaîne JSON, valeur].',
        inputs: { object: 'L\'objet JSON (chaîne JSON).', value: 'La valeur à affecter à la propriété.' },
        parameters: { key: 'La clé de la propriété (notation par points).' },
    },
    DELETE_PROPERTY: {
        label: 'Supprimer une propriété',
        description: 'Supprime une propriété d\'un objet JSON (chaîne) par clé. Gère la notation par points.',
        inputs: { object: 'L\'objet JSON (chaîne JSON) sur lequel opérer.' },
        parameters: { key: 'La clé de la propriété à supprimer (notation par points).' },
    },
    MERGE_OBJECTS: {
        label: 'Fusionner des objets',
        description: 'Fusionne deux objets JSON (chaînes) en un seul (fusion superficielle, le second écrase le premier). Prend 2 entrées : [obj1, obj2].',
        inputs: {
            object1: 'Le premier objet JSON (chaîne JSON).',
            object2: 'Le second objet JSON (chaîne JSON) ; ses clés écrasent celles du premier.',
        },
    },
    HAS_PROPERTY: {
        label: 'Contient une propriété',
        description: 'Vérifie si une propriété existe dans un objet JSON (chaîne). Renvoie vrai/faux.',
        inputs: { object: 'L\'objet JSON (chaîne JSON) sur lequel opérer.' },
        parameters: { key: 'La clé de la propriété à vérifier (notation par points).' },
    },
    GET_KEYS: {
        label: 'Clés de l\'objet',
        description: 'Renvoie les clés d\'un objet JSON sous forme de tableau JSON (chaîne).',
        inputs: { object: 'L\'objet JSON (chaîne JSON) sur lequel opérer.' },
    },
    // ── list ──
    CREATE_LIST: {
        label: 'Créer une liste',
        description: 'Crée un nouveau tableau JSON à partir d\'un paramètre chaîne JSON optionnel, ou un tableau vide si aucun n\'est fourni.',
        parameters: { json: 'Chaîne de tableau JSON optionnelle pour initialiser la liste.' },
    },
    LIST_PUSH: {
        label: 'Ajouter en fin de liste',
        description: 'Ajoute une valeur à la fin d\'un tableau JSON. Prend 2 entrées : [tableau JSON, valeur].',
        inputs: { list: 'Le tableau JSON (chaîne JSON).', value: 'La valeur à ajouter.' },
    },
    LIST_PUSH_PARAM: {
        label: 'Ajouter en fin de liste (constante)',
        description: 'Ajoute une valeur de paramètre statique à la fin d\'un tableau JSON.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
        parameters: { value: 'La valeur à ajouter (analysée en JSON si possible).' },
    },
    LIST_POP: {
        label: 'Retirer en fin de liste',
        description: 'Retire et renvoie le dernier élément d\'un tableau JSON. Renvoie le tableau modifié.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
    },
    LIST_SHIFT: {
        label: 'Retirer en début de liste',
        description: 'Retire et renvoie le premier élément d\'un tableau JSON. Renvoie le tableau modifié.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
    },
    LIST_UNSHIFT: {
        label: 'Ajouter en début de liste',
        description: 'Ajoute une valeur au début d\'un tableau JSON. Prend 2 entrées : [tableau JSON, valeur].',
        inputs: { list: 'Le tableau JSON (chaîne JSON).', value: 'La valeur à ajouter.' },
    },
    LIST_CONCAT: {
        label: 'Concaténer des listes',
        description: 'Concatène deux tableaux JSON. Prend 2 entrées : [tableau1, tableau2].',
        inputs: { list1: 'Le premier tableau JSON (chaîne JSON).', list2: 'Le second tableau JSON (chaîne JSON).' },
    },
    LIST_GET: {
        label: 'Élément de la liste',
        description: 'Récupère l\'élément à un indice donné d\'une liste — un tableau réel (ex. une ligne de GET_EXCEL_RANGE), dont les éléments gardent leur type, ou une chaîne de tableau JSON, dont les éléments sont renvoyés en chaînes.',
        inputs: { list: 'Le tableau, ou une chaîne de tableau JSON, à lire.' },
        parameters: { index: 'L\'indice de l\'élément à récupérer (indices négatifs pris en charge).' },
    },
    LIST_LENGTH: {
        label: 'Taille de la liste',
        description: 'Renvoie la taille d\'un tableau JSON.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
    },
    COUNT: {
        label: 'Compter',
        description: 'Renvoie le nombre d\'éléments de l\'entrée : la taille d\'un tableau de valeurs quelconques (par ex. les nœuds issus de GET_NODE_CHILDREN ou FILTER_NODE) ou d\'une chaîne JSON de tableau, 0 pour null / undefined, 1 pour toute autre valeur simple ; avec plusieurs entrées câblées, le nombre d\'entrées. À associer à GREATER_THAN pour des prédicats comme « a au moins un enfant ». Contrairement à LIST_LENGTH, ne nécessite pas de chaîne JSON.',
        inputs: { values: 'Le tableau (ou la valeur) à compter.' },
    },
    LIST_INCLUDES: {
        label: 'La liste contient',
        description: 'Vérifie si un tableau JSON contient une valeur donnée.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
        parameters: { value: 'La valeur à rechercher (analysée en JSON si possible).' },
    },
    LIST_INDEX_OF: {
        label: 'Indice dans la liste',
        description: 'Renvoie le premier indice d\'une valeur dans un tableau JSON, ou -1 si absente.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
        parameters: { value: 'La valeur à rechercher (analysée en JSON si possible).' },
    },
    LIST_SLICE: {
        label: 'Extraire une portion de liste',
        description: 'Renvoie une portion (slice) d\'un tableau JSON.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
        parameters: {
            start: 'Indice de début (inclus, indices négatifs pris en charge).',
            end: 'Indice de fin (exclu, indices négatifs pris en charge).',
        },
    },
    LIST_REVERSE: {
        label: 'Inverser la liste',
        description: 'Inverse un tableau JSON.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
    },
    LIST_FLATTEN: {
        label: 'Aplatir la liste',
        description: 'Aplatit un tableau JSON imbriqué d\'un niveau.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
    },
    LIST_UNIQUE: {
        label: 'Dédupliquer la liste',
        description: 'Supprime les valeurs primitives en double d\'un tableau JSON.',
        inputs: { list: 'Le tableau JSON (chaîne JSON) sur lequel opérer.' },
    },
    // ── timeseries ──
    GET_ENDPOINT_TIMESERIES: {
        label: 'Série temporelle d\'un endpoint',
        description: 'Récupère la série temporelle d\'un nœud BmsEndpoint sous forme d\'un tableau de points { date, value } (date en ms epoch, value numérique), triés par date. La fenêtre peut être donnée en plage absolue (start/end) ou relative au temps de référence de l\'exécution (windowMs/lastHours/lastDays en arrière depuis « end »). includeValueAtBegin / extendToEnd complètent la valeur aux bornes de la fenêtre pour qu\'un calcul en aval (ex. TIMESERIES_TIME_WEIGHTED_AVERAGE) couvre toute la fenêtre. Renvoie un tableau vide si l\'endpoint n\'a pas de série.',
        inputs: { endpoint: 'Le nœud BmsEndpoint dont on récupère la série.' },
        parameters: {
            start: 'Début absolu de la fenêtre, ms epoch ou date lisible. Prioritaire sur les paramètres de fenêtre relatifs. Par défaut : le début des données (0).',
            end: 'Fin absolue de la fenêtre, ms epoch ou date lisible. Par défaut : le temps de référence de l\'exécution (ou maintenant si indisponible).',
            windowMs: 'Durée de la fenêtre en millisecondes, comptée en arrière depuis « end ». Ignoré si « start » est défini.',
            lastHours: 'Durée de la fenêtre en heures, comptée en arrière depuis « end ». Ignoré si « start » ou « windowMs » est défini.',
            lastDays: 'Durée de la fenêtre en jours, comptée en arrière depuis « end ». Ignoré si « start », « windowMs » ou « lastHours » est défini.',
            includeValueAtBegin: 'Si vrai, inclut la dernière valeur enregistrée avant « start » pour que la série ait une valeur à l\'ouverture de la fenêtre. Faux par défaut.',
            extendToEnd: 'Si vrai, ajoute un point à « end » reprenant la dernière valeur enregistrée, pour prolonger la dernière mesure jusqu\'à la fermeture de la fenêtre. Symétrique à includeValueAtBegin (qui amorce l\'ouverture) ; ensemble ils font couvrir toute la fenêtre à la série, rendant un TIMESERIES_TIME_WEIGHTED_AVERAGE en aval correct sur la fenêtre. Faux par défaut.',
        },
    },
    TIMESERIES_FIRST: {
        label: 'Première valeur (série)',
        description: 'Renvoie la valeur du premier point (le plus ancien) d\'une série ({ date, value }[]). Lève une erreur si la série est vide, sauf si defaultOnEmpty est fourni.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à réduire.' },
        parameters: { defaultOnEmpty: 'Valeur renvoyée si la série est vide (ex. un endpoint défaillant sans données, afin qu\'il contribue cette valeur à une somme en aval). Si absent, le bloc lève une erreur.' },
    },
    TIMESERIES_LAST: {
        label: 'Dernière valeur (série)',
        description: 'Renvoie la valeur du dernier point (le plus récent) d\'une série ({ date, value }[]). Lève une erreur si la série est vide, sauf si defaultOnEmpty est fourni.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à réduire.' },
        parameters: { defaultOnEmpty: 'Valeur renvoyée si la série est vide (ex. un endpoint défaillant sans données, afin qu\'il contribue cette valeur à une somme en aval). Si absent, le bloc lève une erreur.' },
    },
    TIMESERIES_DELTA: {
        label: 'Delta (série)',
        description: 'Renvoie la différence entre la dernière et la première valeur d\'une série (dernière − première). Pour un compteur cumulatif récupéré sur une fenêtre, c\'est la consommation sur cette fenêtre. À combiner avec includeValueAtBegin=true de GET_ENDPOINT_TIMESERIES pour utiliser la valeur de départ de la fenêtre comme « première ». Un point unique donne 0. Lève une erreur si la série est vide, sauf si defaultOnEmpty est fourni (ex. 0 pour un endpoint défaillant qui ne doit rien apporter à une somme).',
        inputs: { series: 'La série temporelle ({ date, value }[]) à réduire.' },
        parameters: { defaultOnEmpty: 'Valeur renvoyée si la série est vide (ex. un endpoint défaillant sans données, afin qu\'il contribue cette valeur à une somme en aval). Si absent, le bloc lève une erreur.' },
    },
    TIMESERIES_TIME_WEIGHTED_AVERAGE: {
        label: 'Moyenne temporelle pondérée',
        description: 'Calcule la moyenne temporelle pondérée d\'une série ({ date, value }[]) avec maintien d\'ordre zéro : chaque valeur est pondérée par la durée jusqu\'au point suivant (modèle en escalier, adapté aux mesures de capteurs), sur l\'étendue [premier point, dernier point]. Pour la rendre correcte sur la fenêtre, façonnez la série à la récupération avec includeValueAtBegin=true (une valeur à l\'ouverture) et extendToEnd=true (la dernière valeur portée jusqu\'à la fermeture) — l\'étendue devient alors la fenêtre. Un point unique — ou une série sans étendue temporelle — donne la moyenne simple des valeurs. Lève une erreur si la série est vide, sauf si defaultOnEmpty est fourni.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à moyenner.' },
        parameters: { defaultOnEmpty: 'Valeur renvoyée si la série est vide (ex. un endpoint défaillant sans données, afin qu\'il contribue cette valeur à une somme en aval). Si absent, le bloc lève une erreur.' },
    },
    TIMESERIES_MIN: {
        label: 'Minimum (série)',
        description: 'Renvoie la valeur minimale d\'une série ({ date, value }[]). Lève une erreur si la série est vide, sauf si defaultOnEmpty est fourni.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à réduire.' },
        parameters: { defaultOnEmpty: 'Valeur renvoyée si la série est vide (ex. un endpoint défaillant sans données, afin qu\'il contribue cette valeur à une somme en aval). Si absent, le bloc lève une erreur.' },
    },
    TIMESERIES_MAX: {
        label: 'Maximum (série)',
        description: 'Renvoie la valeur maximale d\'une série ({ date, value }[]). Lève une erreur si la série est vide, sauf si defaultOnEmpty est fourni.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à réduire.' },
        parameters: { defaultOnEmpty: 'Valeur renvoyée si la série est vide (ex. un endpoint défaillant sans données, afin qu\'il contribue cette valeur à une somme en aval). Si absent, le bloc lève une erreur.' },
    },
    TIMESERIES_AVERAGE: {
        label: 'Moyenne (série)',
        description: 'Renvoie la moyenne arithmétique simple des valeurs d\'une série ({ date, value }[]) — chaque point compte également, quel que soit l\'espacement. Pour une moyenne tenant compte du temps entre mesures (adaptée aux données de capteurs irrégulières), utilisez TIMESERIES_TIME_WEIGHTED_AVERAGE. Lève une erreur si la série est vide, sauf si defaultOnEmpty est fourni.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à moyenner.' },
        parameters: { defaultOnEmpty: 'Valeur renvoyée si la série est vide (ex. un endpoint défaillant sans données, afin qu\'il contribue cette valeur à une somme en aval). Si absent, le bloc lève une erreur.' },
    },
    TIMESERIES_SUM: {
        label: 'Somme (série)',
        description: 'Renvoie la somme des valeurs d\'une série ({ date, value }[]). Lève une erreur si la série est vide, sauf si defaultOnEmpty est fourni (ex. 0).',
        inputs: { series: 'La série temporelle ({ date, value }[]) à sommer.' },
        parameters: { defaultOnEmpty: 'Valeur renvoyée si la série est vide (ex. un endpoint défaillant sans données, afin qu\'il contribue cette valeur à une somme en aval). Si absent, le bloc lève une erreur.' },
    },
    TIMESERIES_COUNT: {
        label: 'Nombre de points (série)',
        description: 'Renvoie le nombre de points d\'une série ({ date, value }[]). Renvoie 0 pour une série vide — un compte est toujours défini, donc ne lève jamais d\'erreur.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à compter.' },
    },
    PUSH_ENDPOINT_VALUE: {
        label: 'Pousser une valeur sur un endpoint',
        description: 'Enregistre une valeur sur un endpoint : met à jour la currentValue de l\'élément du nœud (comme SET_ENDPOINT_VALUE) ET ajoute un point à la série temporelle de l\'endpoint (créant la série si elle n\'existe pas encore). Prend 2 entrées : [nœud endpoint, valeur]. Le point est daté au temps de référence de l\'exécution par défaut, ou au paramètre « date » optionnel. Renvoie la valeur enregistrée.',
        inputs: {
            endpoint: 'Le nœud endpoint sur lequel enregistrer la valeur.',
            value: 'La valeur à définir comme currentValue et à ajouter à la série temporelle.',
        },
        parameters: {
            date: 'Horodatage du point de série, ms epoch ou date lisible. Par défaut : le temps de référence de l\'exécution (ou maintenant si indisponible).',
            updateDirectModificationDate: UPDATE_DIRECT_MODIFICATION_DATE_FR,
        },
    },
    GENERATE_TIMESTAMPS: {
        label: 'Générer des horodatages',
        description: 'Construit un tableau d\'horodatages (epoch ms) pour le jour d\'exécution de l\'analytic — à associer ' +
            'à une colonne de valeurs statiques via COLUMNS_TO_TIMESERIES pour injecter une série quotidienne dont ' +
            'les dates suivent toujours « aujourd\'hui », sans aucune formule de date Excel. Le jour provient du ' +
            'referenceTime de l\'exécution (déterministe pour la reprise/simulation), décalé par « dayOffset ». Deux ' +
            'modes : GRID (par défaut) génère « count » horodatages à partir de « start » espacés de « interval » ; ' +
            'STAMP prend un tableau d\'heures-de-la-journée en entrée (« HH:mm », fractions de temps Excel ou cellules ' +
            'Date) et applique chacune au jour d\'exécution. En mode GRID, « count » vaut par défaut la longueur du ' +
            'tableau d\'entrée (optionnel) — câbler la colonne de valeurs fait donc correspondre l\'axe automatiquement.',
        inputs: {
            reference: 'Optionnel. Mode GRID : tout tableau dont la longueur définit « count » (ex. la colonne de valeurs, ' +
                'pour que l\'axe y corresponde). Mode STAMP : les heures-de-la-journée à appliquer au jour d\'exécution.',
        },
        parameters: {
            mode: 'GRID (générer depuis start+interval) ou STAMP (appliquer les heures-de-la-journée en entrée au jour d\'exécution). Par défaut GRID.',
            interval: 'Espacement en mode GRID : minutes (nombre) ou « 15m »/« 1h »/« 30s »/« 1d ». Requis en mode GRID.',
            start: 'Heure-de-la-journée du premier horodatage en mode GRID (« HH:mm » ou « HH:mm:ss »). Par défaut « 00:00 ».',
            count: 'Nombre d\'horodatages en mode GRID. Par défaut la longueur du tableau d\'entrée câblé.',
            dayOffset: 'Décalage en jours par rapport au jour d\'exécution (referenceTime) : 0 = aujourd\'hui, -1 = hier. Par défaut 0.',
            timezone: '« local » (minuit heure locale du serveur, par défaut) ou « utc » (minuit UTC) pour le début du jour.',
        },
    },
    TIMESERIES_FILTER_RANGE: {
        label: 'Filtrer une série par plage',
        description: 'Garde les points d\'une série temporelle ({ date, value }[]) dont la valeur est dans une plage (« min » et / ou « max », inclus) — ou hors de la plage, avec « keep » outside. Pour une mesure qui n\'a de sens qu\'une partie du temps : la perte de charge d\'un filtre quand son ventilateur tourne (au-dessus de 20 Pa par ex.), un débit quand une pompe tourne, une température quand une pièce est chauffée. Sans lui, les relevés d\'une machine arrêtée (nuits, week-ends) font baisser une moyenne journalière et cassent une tendance. Une valeur qui n\'est pas un nombre est écartée. Sortie triée par date.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à filtrer.' },
        parameters: {
            min: 'Valeur la plus basse gardée (incluse). Vide : pas de borne basse.',
            max: 'Valeur la plus haute gardée (incluse). Vide : pas de borne haute.',
            keep: '« inside » (par défaut) : les points dans [min, max] ; « outside » : les autres.',
        },
    },
    TIMESERIES_DESPIKE: {
        label: 'Nettoyer les pics',
        description: 'Supprime les pics/décrochages transitoires d\'une série temporelle ({ date, value }[]) — par ex. un ' +
            'compteur d\'énergie cumulatif qui lit momentanément 0 (…958, 0, 959…) et injecte d\'énormes fausses ' +
            'variations dans la consommation. Un point n\'est considéré comme un pic que s\'il s\'écarte fortement de ' +
            'la tendance locale ET que la série se rétablit juste après (la lecture suivante revient au niveau des ' +
            'voisins) — les décrochages isolés sont donc retirés tandis que les vraies remises à zéro/débordements ' +
            'du compteur (…958, 0, 1, 2…) sont conservés. L\'échelle de détection est le paramètre « maxDelta » (la ' +
            'plus grande variation plausible entre deux échantillons) ; s\'il est omis, elle vaut « factor » × le pas ' +
            'médian absolu de la série (robuste aux pics eux-mêmes). Cible les pics isolés d\'un seul échantillon. La ' +
            'sortie est triée par date ; une série de moins de 3 points est renvoyée inchangée.',
        inputs: {
            series: 'La série temporelle ({ date, value }[]) à nettoyer.',
        },
        parameters: {
            action: 'Que faire d\'un pic détecté : « drop » (par défaut — retirer le point, la variation relie alors ses bons voisins) ou « interpolate » (remplacer sa valeur par la tendance des voisins, en gardant l\'horodatage et le nombre de points).',
            maxDelta: 'La plus grande variation plausible entre deux échantillons consécutifs. Un point s\'écartant de la tendance locale de plus que cela (alors que la série se rétablit autour) est un pic. Si omis, un seuil automatique est utilisé.',
            factor: 'Multiplicateur du seuil automatique (factor × pas médian absolu) quand « maxDelta » n\'est pas fourni. Par défaut 6.',
            cleanEdges: 'Nettoyer aussi le premier et le dernier point (par défaut vrai). À une extrémité, aucune lecture de « rétablissement » ne confirme le pic : la tendance précédente/suivante est donc extrapolée. Mettez à false pour laisser intact le dernier (et le premier) point — utile lorsque le dernier échantillon est la valeur courante, non encore confirmée, et que vous préférez attendre la lecture suivante pour décider.',
        },
    },
    INSERT_TIMESERIES: {
        label: 'Injecter une série temporelle',
        description: 'Insère en masse une série temporelle ({ date, value }[]) dans la série d\'un endpoint, chaque point à son propre horodatage (créant la série si elle n\'existe pas) — ex. pour réinjecter un historique importé depuis Excel via COLUMNS_TO_TIMESERIES. Prend 2 entrées : [nœud endpoint, série]. Par défaut, ne touche PAS à la currentValue du nœud (réinjecter d\'anciennes données ne doit pas changer la valeur « courante ») ; activez « updateCurrentValue » pour la définir sur le dernier point. Renvoie le nombre de points insérés.',
        inputs: {
            endpoint: 'Le nœud endpoint où insérer la série temporelle.',
            series: 'La série temporelle ({ date, value }[]) à insérer (ex. depuis COLUMNS_TO_TIMESERIES).',
        },
        parameters: {
            updateCurrentValue: 'Si vrai, définit la currentValue du nœud sur la valeur du point le plus récent (date max) après insertion. Par défaut false.',
            updateDirectModificationDate: UPDATE_DIRECT_MODIFICATION_DATE_FR,
        },
    },
    TIMESERIES_RESAMPLE: {
        label: 'Rééchantillonner une série',
        description: 'Met une série temporelle sur des intervalles réguliers — un point par intervalle, daté de son début : la ' +
            'moyenne (par défaut), le min, le max, la somme, la première ou la dernière valeur, ou le nombre de points. Les ' +
            'intervalles qui divisent une journée (« 15m », « 1h ») partent de minuit, les jours entiers de minuit, les ' +
            'semaines entières du lundi et les mois de leur premier jour. À utiliser avant une tendance sur des semaines (la moyenne journalière efface le ' +
            'cycle de la journée) ou pour comparer des séries relevées à des rythmes différents. « fill » donne une valeur ' +
            'aux intervalles sans point : aucune (ils sont omis, par défaut), la valeur précédente, ou zéro.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à rééchantillonner.' },
        parameters: {
            interval: 'La durée d\'un intervalle : « 15m », « 1h », « 1d », « 1w »… (un nombre = des minutes), ou des mois calendaires : « month », « 3mo » (trimestres), « 12mo » (années).',
            aggregate: 'La valeur d\'un intervalle, à partir de ses points : mean (moyenne, par défaut), min, max, sum, first, last ou count.',
            fill: 'Intervalles sans point : « none » les omet (par défaut), « previous » répète la valeur précédente, « zero » donne 0.',
            timezone: 'L\'horloge que suivent les intervalles et les heures : « local » (celle du serveur, par défaut) ou « utc ».',
        },
    },
    // ── maintenance prédictive ──
    TIMESERIES_TREND: {
        label: 'Tendance',
        description: 'La pente d\'une série temporelle : de combien sa valeur change par heure, par jour (par défaut) ou par ' +
            'semaine, d\'après la droite ajustée sur ses points. Positive quand elle monte. Prenez une fenêtre assez longue ' +
            'pour voir la dérive, et rééchantillonnez par jour (TIMESERIES_RESAMPLE « 1d ») quand la mesure suit un cycle ' +
            'journalier. Moins de 2 points, ou aucun écart dans le temps, n\'ont pas de pente : le bloc échoue sauf si ' +
            'defaultOnEmpty est renseigné.',
        inputs: { series: 'La série temporelle ({ date, value }[]) dont mesurer la tendance.' },
        parameters: {
            unit: 'L\'unité de temps de la pente, de l\'horizon ou du temps restant : « hour », « day » (par défaut) ou « week ».',
            method: 'Comment la droite est ajustée : « theil-sen » (par défaut — la médiane des pentes entre paires de points, que quelques mesures aberrantes ne déplacent pas) ou « least-squares » (la droite de régression habituelle).',
            defaultOnEmpty: 'Valeur renvoyée quand la série a moins de 2 points (ex. 0 : pas de tendance). Si omis, le bloc échoue.',
        },
    },
    TIMESERIES_FORECAST: {
        label: 'Prévision',
        description: 'La valeur que la tendance d\'une série temporelle atteint « horizon » heures, jours (par défaut) ou semaines ' +
            'après l\'heure du run — la droite ajustée sur ses points, prolongée. Une prévision en ligne droite : adaptée à ' +
            'une dérive lente (encrassement, usure, compteur), pas à une mesure qui suit un cycle journalier ' +
            '(rééchantillonnez-la par jour d\'abord). Moins de 2 points : le bloc échoue sauf si defaultOnEmpty est renseigné.',
        inputs: { series: 'La série temporelle ({ date, value }[]) à prolonger.' },
        parameters: {
            horizon: 'À quelle distance après l\'heure du run, en « unit » (0 : la valeur de la tendance maintenant).',
            unit: 'L\'unité de temps de l\'horizon : « hour », « day » (par défaut) ou « week ».',
            method: 'Comment la droite est ajustée : « theil-sen » (par défaut, robuste aux mesures aberrantes) ou « least-squares ».',
            defaultOnEmpty: 'Valeur renvoyée quand la série a moins de 2 points. Si omis, le bloc échoue.',
        },
    },
    TIMESERIES_TIME_TO_THRESHOLD: {
        label: 'Temps avant une limite',
        description: 'Durée de vie restante : combien de temps, depuis l\'heure du run, avant que la tendance d\'une série ' +
            'temporelle atteigne une limite — ex. les jours avant que la perte de charge d\'un filtre atteigne le seuil de ' +
            'colmatage, ou avant qu\'un compteur atteigne son intervalle d\'entretien. La tendance est la droite ajustée sur ' +
            'les points (voir TIMESERIES_TREND). « direction » dit dans quel sens va l\'usure : rising (par défaut — la ' +
            'limite est un maximum) ou falling (un minimum). 0 quand la tendance est sur la limite ou au-delà ; ' +
            '« maxHorizon » quand elle ne l\'atteint pas dans ce délai — plate, qui s\'éloigne, trop lente, ou un ajustement ' +
            'moins bon que « minR2 » — pour que LESS_THAN sur le résultat réponde toujours. Moins de 2 points : le bloc ' +
            'échoue sauf si defaultOnEmpty est renseigné. La fenêtre doit être assez longue pour voir la dérive : un ' +
            'endpoint garde le nombre de jours d\'historique que dit son attribut « timeSeries maxDay ».',
        inputs: { series: 'La série temporelle ({ date, value }[]) dont prolonger la tendance.' },
        parameters: {
            threshold: 'La limite, dans l\'unité de la mesure.',
            direction: '« rising » (par défaut) : l\'usure fait monter la valeur vers la limite. « falling » : elle la fait descendre vers elle.',
            unit: 'L\'unité du temps renvoyé : « hour », « day » (par défaut) ou « week ».',
            maxHorizon: 'Le plus loin regardé, en « unit » (par défaut 365) : ce que renvoie le bloc quand la tendance n\'atteint pas la limite dans ce délai.',
            minR2: 'La tendance n\'est retenue que si la droite explique au moins cette part de la variance (0 à 1 ; par défaut 0 : toujours). En dessous, le bloc renvoie maxHorizon.',
            method: 'Comment la droite est ajustée : « theil-sen » (par défaut, robuste aux mesures aberrantes) ou « least-squares ».',
            defaultOnEmpty: 'Valeur renvoyée quand la série a moins de 2 points. Si omis, le bloc échoue.',
        },
    },
    TIMESERIES_ANOMALY_SCORE: {
        label: 'Score d\'anomalie (fenêtre)',
        description: 'À quel point les dernières mesures d\'une série sont inhabituelles par rapport au reste de sa fenêtre, sans ' +
            'modèle à apprendre : (récent − habituel) / dispersion, en écarts-types — 0 est habituel, au-delà de ±3 rare. ' +
            '« recent » est la fin de la fenêtre qui est notée (ex. « 1h » : la moyenne de la dernière heure), le dernier ' +
            'point par défaut ; le reste de la fenêtre est l\'habituel. « robust » (par défaut) prend la médiane et l\'écart ' +
            'absolu médian, que les anomalies elles-mêmes ne déplacent pas. Signé : positif quand plus haut que d\'habitude ' +
            '(ABS pour les deux sens). Pour une mesure qui suit un rythme journalier ou hebdomadaire, un comportement normal ' +
            'appris (LEARN_BASELINE, MODEL_ANOMALY_SCORE) compare chaque heure à la même heure. Moins de 3 points habituels : ' +
            'le bloc échoue sauf si defaultOnEmpty est renseigné.',
        inputs: { series: 'La fenêtre ({ date, value }[]) : sa partie habituelle, puis la partie récente.' },
        parameters: {
            recent: 'La fin de la fenêtre qui est notée : « 15m », « 1h »… Par défaut : le dernier point seul.',
            method: '« robust » (médiane et écart absolu médian, par défaut) ou « zscore » (moyenne et écart-type).',
            minStd: 'La plus petite dispersion retenue, dans l\'unité de la mesure — ex. la résolution du capteur, pour qu\'une mesure très stable ne donne pas un score énorme sur un changement infime.',
            defaultOnEmpty: 'Valeur renvoyée quand la fenêtre a moins de 3 points avant la partie récente. Si omis, le bloc échoue.',
        },
    },
    LOAD_PREDICTIVE_MODEL: {
        label: 'Charger un modèle',
        description: 'Lit un modèle gardé dans un attribut d\'un nœud (par SAVE_PREDICTIVE_MODEL) — ou rien (null) quand le nœud ' +
            'n\'en a pas encore, ce que les blocs d\'apprentissage prennent comme « partir de zéro ». À câbler sur ' +
            'LEARN_BASELINE / LEARN_REGRESSION pour continuer l\'apprentissage, ou sur MODEL_ANOMALY_SCORE / ' +
            'MODEL_EXPECTED_VALUE pour l\'utiliser. Il lit aussi une situation de référence IPMVP (IPMVP_LEARN_BASELINE) et un ' +
            'registre d\'économies (IPMVP_TRACK_SAVINGS). Échoue quand l\'attribut contient autre chose qu\'un modèle : ' +
            'supprimez l\'attribut pour repartir de zéro.',
        inputs: { node: 'Le nœud où le modèle est gardé — en général l\'équipement.' },
        parameters: {
            categoryName: 'La catégorie d\'attributs où le modèle est gardé. Par défaut « Maintenance prédictive ».',
            label: 'L\'attribut qui contient le modèle — un par modèle, ex. « Modèle température de soufflage ».',
        },
    },
    SAVE_PREDICTIVE_MODEL: {
        label: 'Enregistrer un modèle',
        description: 'Garde un modèle dans un attribut d\'un nœud, en JSON (créé s\'il manque) — écrit seulement quand il a changé. ' +
            'Apprendre et enregistrer à chaque run tient le modèle à jour ; un modèle fait quelques ko au plus (un ' +
            'comportement normal par heure de la semaine, c\'est 168 valeurs). Il garde aussi une situation de référence ' +
            'IPMVP et un registre d\'économies (environ 13 ko par an d\'intervalles journaliers). Une simulation ne ' +
            'l\'enregistre pas, ni l\'aperçu d\'un rejeu ; un rattrapage (« Rejouer » → « Rattrapage ») l\'enregistre run ' +
            'après run : un modèle apprend ainsi de l\'historique que le bâtiment a déjà. Renvoie le modèle.',
        inputs: {
            node: 'Le nœud où garder le modèle — en général l\'équipement.',
            model: 'Le modèle, issu de LEARN_BASELINE, LEARN_REGRESSION ou IPMVP_LEARN_BASELINE — ou un registre issu de IPMVP_TRACK_SAVINGS.',
        },
        parameters: {
            categoryName: 'La catégorie d\'attributs où garder le modèle. Par défaut « Maintenance prédictive ».',
            label: 'L\'attribut qui contient le modèle — un par modèle, ex. « Modèle température de soufflage ».',
        },
    },
    LEARN_BASELINE: {
        label: 'Apprendre le comportement normal',
        description: 'Apprend le comportement normal d\'une mesure : sa valeur habituelle et sa dispersion pour chaque heure de la ' +
            'semaine (par défaut), de la journée, ou globalement. Les points sont d\'abord moyennés par « interval » ; seuls ' +
            'les intervalles terminés à l\'heure du run et pas encore appris sont pris, si bien qu\'un run qui relit une ' +
            'fenêtre qui chevauche la précédente n\'apprend rien deux fois. Les anciens intervalles pèsent de moins en moins ' +
            '(« halfLifeDays »), si bien que le comportement normal suit les saisons ; une valeur loin de la normale de son ' +
            'heure (« clampZ ») est apprise comme si elle était à cette distance, pour qu\'une panne ne devienne pas la ' +
            'norme. Câblez le modèle issu de LOAD_PREDICTIVE_MODEL (rien la première fois), puis enregistrez la sortie avec ' +
            'SAVE_PREDICTIVE_MODEL. Une heure de la semaine est connue après une dizaine d\'intervalles — deux à trois ' +
            'semaines d\'historique à 15 min avec « hourOfWeek » ; une fenêtre plus longue au premier run apprend de ce que ' +
            'l\'endpoint garde. Changer la saisonnalité, l\'intervalle ou le fuseau repart d\'un nouveau modèle.',
        inputs: {
            model: 'Le modèle appris jusqu\'ici (LOAD_PREDICTIVE_MODEL) : rien pour partir de zéro.',
            series: 'Les points de la mesure à apprendre ({ date, value }[]), ex. GET_ENDPOINT_TIMESERIES sur le dernier jour.',
        },
        parameters: {
            seasonality: 'Ce dont dépend la « normale » : « hourOfWeek » (par défaut — semaine et week-end à part), « hourOfDay », ou « none » (une seule valeur normale).',
            interval: 'Les points sont moyennés par intervalle avant d\'être appris : « 15m » (par défaut), « 1h »… Le même intervalle sert au score.',
            halfLifeDays: 'Après ce nombre de jours, un intervalle pèse moitié moins (par défaut 30) ; 0 : il garde son poids pour toujours.',
            clampZ: 'Une valeur à plus de ce nombre d\'écarts-types de la normale de son heure est apprise à cette distance (par défaut 4) ; 0 : apprise telle quelle.',
            timezone: 'L\'horloge que suivent les intervalles et les heures : « local » (celle du serveur, par défaut) ou « utc ».',
        },
    },
    LEARN_REGRESSION: {
        label: 'Apprendre le comportement attendu',
        description: 'Apprend comment une mesure dépend d\'autres — un modèle de comportement attendu : ex. la puissance d\'un ' +
            'ventilateur selon sa vitesse, celle d\'un groupe froid selon sa charge et la température extérieure. Une ' +
            'régression linéaire : cible ≈ a + b₁·mesure₁ + b₂·mesure₂… ; ce qu\'elle n\'explique pas est le résidu, dont la ' +
            'dispersion habituelle est apprise aussi. Quand l\'équipement s\'use, les mêmes conditions demandent plus de ' +
            'puissance : MODEL_ANOMALY_SCORE voit le résidu grandir. Les séries sont moyennées par « interval » et appariées ' +
            'par intervalle ; seuls les intervalles terminés à l\'heure du run et pas encore appris sont pris. Les anciens ' +
            'intervalles pèsent de moins en moins (« halfLifeDays »). Câblez le modèle issu de LOAD_PREDICTIVE_MODEL (rien ' +
            'la première fois), la série cible, puis une série par mesure ; enregistrez la sortie avec SAVE_PREDICTIVE_MODEL. ' +
            'Ses coefficients sont connus dès qu\'il a plus d\'intervalles que de mesures + 1.',
        inputs: {
            model: 'Le modèle appris jusqu\'ici (LOAD_PREDICTIVE_MODEL) : rien pour partir de zéro.',
            target: 'La mesure à expliquer ({ date, value }[]), ex. la puissance.',
            measures: 'Les mesures qui l\'expliquent, une série par entrée.',
        },
        parameters: {
            interval: 'Les séries sont moyennées et appariées par intervalle : « 15m » (par défaut), « 1h », « 1d »… ou « month ».',
            halfLifeDays: 'Après ce nombre de jours, un intervalle pèse moitié moins (par défaut 30) ; 0 : il garde son poids pour toujours.',
            timezone: 'L\'horloge que suivent les intervalles : « local » (celle du serveur, par défaut) ou « utc ».',
        },
    },
    MODEL_ANOMALY_SCORE: {
        label: 'Score d\'anomalie (modèle)',
        description: 'L\'écart entre une mesure et ce qu\'attend un modèle appris, en écarts-types : 0 est normal, au-delà de ±3 ' +
            'rare, signé (positif : plus haut qu\'attendu ; ABS pour les deux sens). Avec un comportement normal ' +
            '(LEARN_BASELINE) : la valeur réelle face à la normale de son heure. Avec une régression (LEARN_REGRESSION) : la ' +
            'valeur réelle face à celle attendue d\'après les mesures, câblées après elle dans le même ordre qu\'à ' +
            'l\'apprentissage. La valeur réelle est un nombre (noté à l\'heure du run) ou une série, moyennée par ' +
            'l\'intervalle du modèle et notée intervalle par intervalle, puis réduite (« reduce ») : la moyenne (par défaut — ' +
            'une dérive qui dure, pas une mesure isolée), la dernière, ou la plus éloignée de 0. 0 tant que le modèle ne ' +
            'sait pas encore (moins de « minSamples » intervalles pour cette heure, ou en tout).',
        inputs: {
            model: 'Le modèle appris (LOAD_PREDICTIVE_MODEL, ou un bloc d\'apprentissage).',
            actual: 'La mesure : une valeur, ou sa série récente.',
            measures: 'Régression seulement : les mesures qui l\'expliquent, dans l\'ordre appris — des séries avec une série, des valeurs avec une valeur.',
        },
        parameters: {
            reduce: 'Pour une série : « mean », la moyenne des scores des intervalles (par défaut), « last » le dernier, ou « maxAbs » le plus éloigné de 0.',
            minSamples: 'Intervalles que le modèle doit avoir appris (pour cette heure, avec un comportement normal) avant de noter (par défaut 10). Avant : 0.',
            minStd: 'La plus petite dispersion retenue, dans l\'unité de la mesure — ex. la résolution du capteur, pour qu\'une mesure très stable ne donne pas un score énorme sur un changement infime.',
        },
    },
    MODEL_EXPECTED_VALUE: {
        label: 'Valeur attendue (modèle)',
        description: 'La valeur qu\'attend un modèle appris : avec un comportement normal, la valeur normale de l\'heure du run ; ' +
            'avec une régression, la valeur attendue d\'après les mesures câblées après le modèle (des valeurs, ou des ' +
            'séries dont le dernier point est pris), dans l\'ordre appris. Ex. pour enregistrer la puissance attendue à côté ' +
            'de la réelle, pour une courbe. Quand le modèle ne sait pas encore (heure jamais apprise, pas encore de ' +
            'coefficients) : le bloc échoue sauf si defaultOnEmpty est renseigné.',
        inputs: {
            model: 'Le modèle appris (LOAD_PREDICTIVE_MODEL, ou un bloc d\'apprentissage).',
            measures: 'Régression seulement : les mesures, dans l\'ordre appris.',
        },
        parameters: {
            minSamples: 'Comportement normal : intervalles que l\'heure doit avoir appris pour donner sa valeur (par défaut 1).',
            defaultOnEmpty: 'Valeur renvoyée quand le modèle ne sait pas encore. Si omis, le bloc échoue.',
        },
    },
    // ── énergie et IPMVP ──
    TIMESERIES_CONSUMPTION: {
        label: 'Énergie par intervalle',
        description: 'L\'énergie de chaque jour (ou heure, semaine, mois) d\'après un compteur, datée du début de l\'intervalle. ' +
            '« source » : « index » (par défaut) pour un compteur qui ne fait que croître (kWh, m³) : chaque pas entre deux ' +
            'relevés est réparti sur sa durée, si bien qu\'un jour reçoit sa part d\'un pas qui passe minuit ; un relevé ' +
            'plus bas que le précédent est un compteur reparti de 0 (compteur remplacé, tour de compteur) et compte pour la ' +
            'nouvelle valeur — retirez d\'abord les chutes momentanées avec TIMESERIES_DESPIKE. « power » pour une puissance ' +
            'instantanée, intégrée dans le temps : des kW donnent des kWh ; des relevés espacés de plus de « maxGap » ne sont ' +
            'pas intégrés entre eux. Un intervalle n\'est donné que si les relevés le couvrent — un au début ou avant, un à ' +
            'la fin ou après — si bien que les jours partiels aux bords d\'une fenêtre sont omis, et le run suivant les donne ' +
            'entiers : lisez la fenêtre avec GET_ENDPOINT_TIMESERIES « includeValueAtBegin ».',
        inputs: { series: 'Les relevés du compteur ({ date, value }[]) : un index, ou une puissance.' },
        parameters: {
            source: '« index » (par défaut) : un compteur qui ne fait que croître. « power » : une puissance instantanée, intégrée dans le temps.',
            interval: 'La durée d\'un intervalle : « 1d » (par défaut), « 1h », « 1w », ou des mois calendaires : « month ».',
            factor: 'Multiplie le résultat (par défaut 1) : poids d\'impulsion, 0.001 pour une puissance en W et des kWh…',
            maxGap: 'Puissance seulement : des relevés plus espacés que cela ne sont pas intégrés entre eux, et les intervalles qu\'ils couvrent sont omis (par défaut « 1h » ; « 0 » : toujours intégrés).',
            partial: 'Donne aussi les intervalles que les relevés ne couvrent qu\'en partie, avec ce qu\'ils couvrent (par défaut faux).',
            timezone: 'L\'horloge que suivent les jours et les mois : « local » (celle du serveur, par défaut) ou « utc ».',
        },
    },
    TIMESERIES_DEGREE_DAYS: {
        label: 'Degrés-jours (DJU)',
        description: 'Les degrés-jours (DJU) d\'après la température extérieure : pour chaque jour, de combien elle était sous la ' +
            'base (chauffage, par défaut) ou au-dessus (climatisation), additionnés sur chaque intervalle — la variable ' +
            'météo d\'une situation de référence énergétique. « method » : « mean » (par défaut) prend la température ' +
            'moyenne du jour, pondérée par le temps ; « minmax » (min + max) / 2 des relevés du jour, la convention ' +
            'Météo-France ; « hourly » compte chaque heure à part (/ 24), si bien qu\'un jour doux avec des heures froides ' +
            'compte quand même. Un jour n\'est donné que si les relevés le couvrent, sans trou plus long que « maxGap » ; un ' +
            'intervalle de plusieurs jours seulement si tous ses jours sont couverts — les jours partiels aux bords d\'une ' +
            'fenêtre sont omis, le run suivant les donne entiers. Daté du début de l\'intervalle.',
        inputs: { temperature: 'La température extérieure ({ date, value }[]), en °C.' },
        parameters: {
            kind: '« heating » (par défaut) : les degrés sous la base. « cooling » : les degrés au-dessus.',
            base: 'La température de base, °C (par défaut 18, la base usuelle des DJU en France) : celle au-dessus de laquelle le bâtiment n\'a plus besoin de chauffage (en dessous de laquelle, pour la climatisation).',
            method: '« mean » (par défaut) : d\'après la moyenne du jour pondérée par le temps. « minmax » : d\'après (min + max) / 2. « hourly » : chaque heure à part, / 24.',
            interval: 'Les degrés-jours sont additionnés par intervalle : « 1d » (par défaut), « 1h », « 1w », ou des mois calendaires : « month ».',
            maxGap: 'Un jour dont des relevés sont plus espacés que cela est omis (par défaut « 3h » ; « 0 » : pas de limite).',
            timezone: 'L\'horloge que suivent les jours et les mois : « local » (celle du serveur, par défaut) ou « utc ».',
        },
    },
    TIMESERIES_DAY_TYPE: {
        label: 'Jour ouvré',
        description: 'Une variable de calendrier : pour chaque point d\'une série, 1 quand son jour est un jour ouvré — l\'un des ' +
            '« days » (du lundi au vendredi par défaut), pas un jour férié — sinon 0, à la date du point. Câblez la série de ' +
            'l\'énergie par jour : vous obtenez 1 ou 0 par jour, en face, la variable dont une situation de référence a ' +
            'besoin pour un bâtiment occupé. Avec un « interval » (« 1w », « month »), le nombre de jours ouvrés de ' +
            'l\'intervalle qui commence à chaque point à la place — pour une référence hebdomadaire ou mensuelle. ' +
            '« publicHolidays » ajoute les jours fériés français (lundi de Pâques, Ascension, lundi de Pentecôte compris), ' +
            '« holidays » tout autre jour non travaillé.',
        inputs: { series: 'Une série dont classer les dates ({ date, value }[]) : en général l\'énergie par jour.' },
        parameters: {
            days: 'Les jours ouvrés : « mon-fri » (par défaut), « mon-sat », « lun,mar,jeu », « 1-5 » (1 est lundi)…',
            publicHolidays: 'Les jours fériés non travaillés : « none » (aucun, par défaut), « france », ou « france-alsace-moselle » (avec le Vendredi saint et le 26 décembre).',
            holidays: 'D\'autres jours non travaillés, séparés par des virgules : « 2025-12-24, 2025-12-31 » ou « 24/12/2025, 31/12/2025 ».',
            interval: 'Vide (par défaut) : 1 ou 0 pour le jour de chaque point. « 1w », « month »… : le nombre de jours ouvrés de l\'intervalle qui contient chaque point.',
            timezone: 'L\'horloge que suivent les jours : « local » (celle du serveur, par défaut) ou « utc ».',
        },
    },
    IPMVP_LEARN_BASELINE: {
        label: 'Apprendre la situation de référence (IPMVP)',
        description: 'Apprend la situation de référence d\'une mesure et vérification IPMVP (options B et C) : comment l\'énergie ' +
            'mesurée pendant la période de référence dépend de ses variables — degrés-jours, jours ouvrés, une ' +
            'production… — par régression linéaire, énergie ≈ a + b₁·variable₁ + b₂·variable₂… ; sans variable, l\'énergie ' +
            'moyenne. L\'énergie et les variables arrivent avec un point par « interval » (un jour par défaut) et sont ' +
            'appariées par intervalle : calculez-les avec le même intervalle (TIMESERIES_CONSUMPTION, TIMESERIES_DEGREE_DAYS, ' +
            'TIMESERIES_DAY_TYPE) — une série qui a plusieurs points dans un intervalle est refusée. Seuls les intervalles entièrement dans la période de ' +
            'référence (« baselineStart » à « baselineEnd », en règle générale une année qui couvre toutes les saisons), ' +
            'terminés à l\'heure du run et pas encore appris sont pris : apprendre chaque nuit sur les deux derniers jours ' +
            'donne le modèle appris d\'un coup sur toute la période, et après « baselineEnd » le modèle ne change plus. Une ' +
            'référence mensuelle demande des mois entiers dans la fenêtre : le 1er, lisez les 35 derniers jours d\'endpoints ' +
            'qui les gardent (leur « timeSeries maxDay »). ' +
            'Câblez le modèle issu de LOAD_PREDICTIVE_MODEL (rien la première fois), l\'énergie, puis les variables, et ' +
            'enregistrez la sortie avec SAVE_PREDICTIVE_MODEL. Vérifiez-le avec IPMVP_BASELINE_STATISTICS ; c\'est aussi une ' +
            'régression, que MODEL_EXPECTED_VALUE et MODEL_ANOMALY_SCORE savent lire. Changer l\'intervalle, le fuseau ou le ' +
            'nombre de variables repart d\'un nouveau modèle ; changer la période ne désapprend rien.',
        inputs: {
            model: 'La situation de référence apprise jusqu\'ici (LOAD_PREDICTIVE_MODEL) : rien pour partir de zéro.',
            energy: 'L\'énergie mesurée ({ date, value }[]), un point par intervalle : TIMESERIES_CONSUMPTION avec le même intervalle.',
            variables: 'Les variables dont dépend l\'énergie, une série par entrée, dans l\'ordre (ex. les degrés-jours, puis le jour ouvré).',
        },
        parameters: {
            baselineStart: 'Le premier jour de la période de référence : « 2025-01-01 » (minuit, dans le fuseau), « 01/01/2025 », ou des ms epoch.',
            baselineEnd: 'Le lendemain de la fin de la période de référence : « 2026-01-01 » pour l\'année 2025. Les intervalles qui finissent après ne sont pas appris.',
            interval: 'L\'intervalle de l\'énergie et des variables, un point chacune, appariées par intervalle : « 1d » (par défaut), « 1h », « 1w », ou des mois calendaires : « month ».',
            variableNames: 'Les noms des variables, dans l\'ordre câblé, séparés par des virgules — ex. « DJU, Jours ouvrés » — repris par IPMVP_BASELINE_STATISTICS.',
            timezone: 'L\'horloge que suivent les jours et les mois : « local » (celle du serveur, par défaut) ou « utc ».',
        },
    },
    IPMVP_BASELINE_STATISTICS: {
        label: 'Statistiques de la référence (IPMVP)',
        description: 'La qualité d\'une situation de référence, selon les statistiques de l\'ASHRAE Guideline 14 et de l\'IPMVP — un ' +
            'objet : « r2 » (la part de la variation de l\'énergie qu\'expliquent les variables), « cvrmse » et « nmbe » ' +
            '(%, la dispersion et le biais de ce qu\'elles n\'expliquent pas, rapportés à l\'énergie moyenne), « coefficients » ' +
            '(la valeur, l\'erreur type et la statistique t de chaque variable), « samples », « autocorrelation » des résidus, ' +
            '« complete » (la période de référence est terminée), les « checks » face aux limites, et « valid » quand la ' +
            'période est terminée et que tout passe. Limites par défaut : CV(RMSE) ≤ 15 % et |NMBE| ≤ 5 % pour des données ' +
            'mensuelles, 30 % et 10 % pour des intervalles plus courts (les limites horaires de la Guideline 14) ; R² ≥ 0,75 ' +
            'et |t| ≥ 2 pour chaque variable (la pratique courante). Lisez un chiffre avec GET_PROPERTY (clé « cvrmse », ' +
            '« r2 », « valid »…).',
        inputs: { model: 'La situation de référence, issue de IPMVP_LEARN_BASELINE ou de LOAD_PREDICTIVE_MODEL.' },
        parameters: {
            maxCvrmse: 'Le plus grand CV(RMSE) accepté, % (par défaut 15 pour des intervalles mensuels, 30 sinon).',
            maxNmbe: 'Le plus grand |NMBE| accepté, % (par défaut 5 pour des intervalles mensuels, 10 sinon).',
            minR2: 'Le plus petit R² accepté (par défaut 0,75).',
            minTStat: 'Le plus petit |t| accepté pour le coefficient de chaque variable (par défaut 2 : significatif à environ 95 %).',
        },
    },
    IPMVP_ADJUSTED_BASELINE: {
        label: 'Référence ajustée (IPMVP)',
        description: 'La situation de référence ajustée : pour chaque intervalle de la série d\'énergie, l\'énergie qu\'attend la ' +
            'situation de référence dans les conditions de cet intervalle (ses variables) — ce que le bâtiment aurait ' +
            'consommé sans l\'amélioration. « result » donne celle-ci (par défaut), l\'énergie mesurée, ou les économies ' +
            '(référence ajustée − mesure : l\'énergie évitée), un point par intervalle que partagent l\'énergie et les ' +
            'variables, daté de son début. Les variables sont câblées dans l\'ordre où la référence les a apprises, et ' +
            'combinées par intervalle de la même façon. Pour une courbe (INSERT_TIMESERIES dans un endpoint dédié) ou un ' +
            'total sur une fenêtre (TIMESERIES_SUM) ; IPMVP_TRACK_SAVINGS garde les intervalles d\'un run à l\'autre. ' +
            '« nonRoutineAdjustment » ajoute une énergie fixe à chaque intervalle, pour un changement que les variables ne ' +
            'rendent pas (un étage ajouté, un nouvel usage).',
        inputs: {
            model: 'La situation de référence, issue de IPMVP_LEARN_BASELINE ou de LOAD_PREDICTIVE_MODEL.',
            energy: 'L\'énergie mesurée par intervalle ({ date, value }[]), ex. TIMESERIES_CONSUMPTION par jour.',
            variables: 'Les variables dont dépend l\'énergie, une série par entrée, dans l\'ordre où la référence les a apprises.',
        },
        parameters: {
            result: '« adjustedBaseline » (référence ajustée, par défaut), « measured » (mesure), ou « savings » (économies : référence ajustée − mesure).',
            nonRoutineAdjustment: 'Énergie ajoutée à la référence ajustée de chaque intervalle (par défaut 0 ; négative pour en retirer).',
        },
    },
    IPMVP_TRACK_SAVINGS: {
        label: 'Suivre les économies (IPMVP)',
        description: 'Garde les économies de la période de suivi, intervalle par intervalle, dans un registre : pour chaque ' +
            'intervalle terminé à l\'heure du run, dans la période de suivi (« reportingStart », par défaut la fin de la ' +
            'période de référence, à « reportingEnd »), la référence ajustée (ce qu\'attend la situation de référence pour ' +
            'ses variables) et l\'énergie mesurée. Un intervalle suivi à nouveau est remplacé, pas ajouté : un run qui lit ' +
            'les deux derniers jours chaque nuit garde chaque jour une fois, et les économies cumulées restent justes quel ' +
            'que soit le nombre de runs. Câblez le registre issu de LOAD_PREDICTIVE_MODEL (rien la première fois), la ' +
            'situation de référence, l\'énergie et les variables dans l\'ordre appris ; enregistrez la sortie avec ' +
            'SAVE_PREDICTIVE_MODEL dans son propre attribut, et lisez-la avec IPMVP_SAVINGS. Avant la période de suivi, il ' +
            'reste vide. Le registre garde aussi les statistiques de la référence, pour l\'incertitude. Environ 13 ko par an ' +
            'd\'intervalles journaliers.',
        inputs: {
            ledger: 'Le registre gardé jusqu\'ici (LOAD_PREDICTIVE_MODEL) : rien pour commencer.',
            model: 'La situation de référence, issue de IPMVP_LEARN_BASELINE ou de LOAD_PREDICTIVE_MODEL.',
            energy: 'L\'énergie mesurée par intervalle ({ date, value }[]), ex. TIMESERIES_CONSUMPTION par jour.',
            variables: 'Les variables dont dépend l\'énergie, une série par entrée, dans l\'ordre où la référence les a apprises.',
        },
        parameters: {
            reportingStart: 'Le premier jour de la période de suivi : « 2026-01-01 »… Par défaut : la fin de la période de référence.',
            reportingEnd: 'Le lendemain de la fin de la période de suivi. Par défaut : aucune, elle continue.',
            nonRoutineAdjustment: 'Énergie ajoutée à la référence ajustée de chaque intervalle suivi (par défaut 0 ; négative pour en retirer) : un changement que les variables ne rendent pas.',
            timezone: 'L\'horloge dans laquelle lire « reportingStart » et « reportingEnd » : « local » (celle du serveur, par défaut) ou « utc ».',
        },
    },
    IPMVP_SAVINGS: {
        label: 'Économies (IPMVP)',
        description: 'Totalise un registre d\'économies (IPMVP_TRACK_SAVINGS) sur une partie de la période de suivi. « result » : ' +
            '« savings » (par défaut : l\'énergie évitée, référence ajustée − mesure ; positive quand de l\'énergie a été ' +
            'économisée), « percent » (en % de la référence ajustée), « adjustedBaseline », « measured », « uncertainty » ' +
            '(l\'incertitude des économies, en énergie, au niveau « confidence »), « uncertaintyPercent » (cette incertitude ' +
            'en % des économies : la Guideline 14 demande moins de 50 % à 68 % de confiance) ou « intervals » (combien ont ' +
            'été suivis). « range » : « all » (par défaut : le cumul depuis le début de la période de suivi), « last » (le ' +
            'dernier intervalle), « currentMonth », « previousMonth », « currentYear », « previousYear » (calendaires, à ' +
            'l\'heure du run). L\'incertitude suit la Guideline 14 (annexe B) : t × 1,26 × CV(RMSE) × √((n/n′)·(1 + 2/n′)/m) ' +
            '× référence ajustée, n′ corrigeant l\'autocorrélation des résidus journaliers ou horaires. Aucun intervalle dans ' +
            'la plage : le bloc échoue sauf si defaultOnEmpty est renseigné.',
        inputs: { ledger: 'Le registre, issu de IPMVP_TRACK_SAVINGS ou de LOAD_PREDICTIVE_MODEL.' },
        parameters: {
            result: 'Ce qu\'il faut donner : « savings » (économies, par défaut), « percent », « adjustedBaseline », « measured », « uncertainty », « uncertaintyPercent » ou « intervals ».',
            range: 'Quels intervalles : « all » (par défaut, depuis le début de la période de suivi), « last », « currentMonth » (mois en cours), « previousMonth » (mois précédent), « currentYear » ou « previousYear ».',
            from: 'Seulement les intervalles à partir de ce jour : « 2026-03-01 »… (dans la plage).',
            to: 'Seulement les intervalles avant ce jour (dans la plage).',
            confidence: 'Le niveau de confiance de l\'incertitude, de 0 à 1 (par défaut 0,68, celui de la Guideline 14 ; 0,9 est courant dans les rapports IPMVP).',
            defaultOnEmpty: 'Valeur renvoyée quand la plage n\'a aucun intervalle (ou que le résultat ne peut pas être donné : un pourcentage de 0). Si omis, le bloc échoue.',
        },
    },
    // ── http ──
    CURL_REQUEST: {
        label: 'Requête cURL',
        description: 'Analyse une commande curl et effectue la requête HTTP, renvoyant le corps de la réponse sous forme de chaîne (les réponses JSON sont sérialisées afin d\'être passées à GET_PROPERTY / PARSE_NUMBER). La commande curl provient de l\'entrée câblée si présente, sinon du paramètre « curl ». Prend en charge -X, -H, -d/--data*, --json, -u, -G, -b, -A, -e. Lève une erreur sur les erreurs réseau et les réponses non-2xx (le statut et le corps sont inclus dans l\'erreur).',
        inputs: { curl: 'Commande curl optionnelle. Remplace le paramètre « curl » lorsqu\'elle est câblée (ex. un modèle de curl stocké sur un nœud).' },
        parameters: {
            curl: 'La commande curl à analyser et exécuter (utilisée quand aucune entrée curl n\'est câblée).',
            timeoutMs: 'Délai d\'expiration de la requête en millisecondes (30000 par défaut).',
        },
    },
    // ── network ──
    PING: {
        label: 'Ping',
        description: 'Vérifie qu\'une machine répond sur le réseau, vu de la machine où tourne l\'analytique (l\'organe d\'analyse) : renvoie vrai si elle répond, faux sinon. Une machine injoignable est un résultat, pas une erreur : un IF peut en faire une alerte (par ex. SEND_MAIL). Sans « port », un ping ICMP (la machine de l\'organe doit avoir la commande ping) ; avec un port, une connexion TCP à ce port (par ex. 22, 443 ou 502) — pour les machines ou les VPN qui bloquent le ping. Chaque tentative attend au plus « timeoutMs » ; la machine n\'est déclarée injoignable que si toutes les tentatives échouent, si bien qu\'un paquet perdu ne déclenche pas d\'alerte. Le bloc n\'échoue que si la vérification est impossible : pas d\'hôte, un port invalide, ou une commande ping qui ne fonctionne pas.',
        inputs: { host: 'Hôte dynamique, optionnel ; s\'il est câblé, il remplace le paramètre « host ».' },
        parameters: {
            host: 'Adresse IP ou nom de la machine à vérifier, par ex. « 10.8.0.1 » (sauf si l\'entrée host est câblée).',
            port: 'Port TCP auquel se connecter, par ex. 443. Laisser vide pour un ping ICMP.',
            timeoutMs: 'Temps d\'attente d\'une réponse à chaque tentative, en millisecondes (5000 par défaut ; en secondes entières pour un ping).',
            attempts: 'Nombre de tentatives avant de déclarer la machine injoignable (3 par défaut, 10 au plus).',
        },
    },
    // ── string ──
    FORMAT_STRING: {
        label: 'Formater une chaîne',
        description: 'Construit une chaîne à partir d\'un modèle en substituant les repères positionnels {0}, {1}, … par les entrées câblées, dans l\'ordre (input[0] → {0}, input[1] → {1}, …). Les chaînes sont insérées telles quelles, les objets/tableaux en JSON, les autres valeurs via String(). Pratique pour construire des commandes curl, des URL, des corps de requête ou des messages dynamiques (ex. injecter un jeton d\'authentification dans une requête). Seuls {chiffres} sont des repères ; les accolades JSON comme {"k":"v"} sont conservées.',
        inputs: { values: 'Valeurs à substituer à {0}, {1}, … dans l\'ordre du modèle.' },
        parameters: { template: 'Le modèle avec des repères positionnels, ex. « Bearer {0} ».' },
    },
    // ── ticket ──
    CREATE_TICKET: {
        label: 'Créer un ticket',
        description: 'Crée un ticket rattaché au nœud en entrée, sous un contexte de tickets (alias workflow) → processus (alias domaine) résolus par nom via les paramètres. Le ticket est placé automatiquement dans la première étape du processus. Renvoie le nœud du ticket (chaînable vers MOVE_TICKET_TO_NEXT_STEP). La résolution est par nom — le premier contexte correspondant, puis le premier processus correspondant à l\'intérieur, sont utilisés. Câblez une deuxième entrée pour donner le ticket à partir de données : un nom, ou un objet comme une ligne de GET_EXCEL_ROWS — ses clés « name », « priority », « description » et « declarer_id » sont les champs du ticket (elles remplacent les paramètres) et toute autre clé devient un attribut du ticket. Les analytiques s\'exécutent à chaque déclenchement : réglez « ifExists » sur « reuse » pour ne créer un ticket qu\'une fois.',
        inputs: {
            node: 'Le nœud auquel le ticket est rattaché (ex. le nœud de travail / équipement / pièce concerné).',
            ticket: 'Optionnel : le nom du ticket, ou un objet de champs et d\'attributs du ticket (ex. une ligne de GET_EXCEL_ROWS lue avec les colonnes « Nom=name, Priorité=priority »).',
        },
        parameters: {
            contextName: 'Nom du contexte de tickets (alias workflow) auquel appartient le ticket.',
            processName: 'Nom du processus (alias domaine) dans le contexte. Le ticket est créé dans sa première étape.',
            name: 'Le nom / titre du ticket (sauf si l\'entrée ticket en donne un).',
            priority: 'Priorité optionnelle du ticket : 0 (occasionnelle), 1 (normale) ou 2 (urgente).',
            description: 'Description optionnelle du ticket.',
            ticketType: 'Type de ticket optionnel — « Ticket » (par défaut) ou « Alarm ».',
            attributesCategory: 'Catégorie d\'attributs des clés supplémentaires de l\'entrée ticket. Par défaut « default » : la catégorie propre du ticket, où le service de tickets conserve son nom, sa priorité, sa description, son étape, …',
            ifExists: 'Quand le nœud a déjà un ticket du même nom dans ce processus (dans n\'importe quelle étape, archive comprise) : « allow » (par défaut — en créer un autre), « reuse » (le renvoyer, inchangé) ou « error ».',
        },
    },
    GET_TICKETS_FROM_NODE: {
        label: 'Tickets d\'un nœud',
        description: 'Renvoie les nœuds tickets rattachés au nœud en entrée sous forme d\'un tableau de SpinalNode (vide s\'il n\'y en a pas). Utile pour éviter les doublons — ex. ne créer un ticket que si cette liste est vide. Se compose avec les blocs de nœuds (FIRST_NODE, FILTER_NODE, GET_ATTRIBUTE, …) ; alimentez un nœud ticket à MOVE_TICKET_TO_NEXT_STEP.',
        inputs: { node: 'Le nœud dont on liste les tickets rattachés.' },
    },
    MOVE_TICKET_TO_NEXT_STEP: {
        label: 'Passer le ticket à l\'étape suivante',
        description: 'Fait avancer un ticket à l\'étape suivante de son processus. Prend le NŒUD du ticket en entrée (ex. un élément de GET_TICKETS_FROM_NODE). Le contexte (workflow) est résolu par nom via le paramètre ; le processus est déduit du ticket. Renvoie le nœud du ticket (inchangé) pour le chaînage. Aucune action si le ticket est déjà à la dernière étape.',
        inputs: { ticket: 'Le nœud ticket à faire avancer (le type doit être « SpinalSystemServiceTicketTypeTicket »).' },
        parameters: { contextName: 'Nom du contexte de tickets (alias workflow) auquel appartient le ticket.' },
    },
    // ── mail ──
    SEND_MAIL: {
        label: 'Envoyer un mail',
        description: 'Envoie un e-mail depuis le compte mail de l\'organe — l\'adresse no-reply de l\'entreprise, configurée sur l\'organe, jamais dans l\'analytique. Câblez d\'abord le ou les destinataires (une adresse, une liste séparée par « , » ou « ; », ou une liste d\'adresses — par ex. lue sur un ticket), puis les valeurs à insérer : {0} dans « subject » ou « body » est remplacé par la deuxième entrée câblée, {1} par la troisième, etc. Avec « format » html, le corps est envoyé en HTML et les valeurs insérées sont échappées. Exécuter une analytique depuis le constructeur envoie de vrais mails : activez « dryRun » pour construire le mail sans l\'envoyer. Renvoie { sent, to, subject, messageId }.',
        inputs: {
            to: 'Adresse(s) du destinataire : une adresse, une liste séparée par « , » ou « ; », ou une liste d\'adresses.',
            values: 'Valeurs des emplacements {0}, {1}, … du sujet et du corps, dans l\'ordre de câblage (après le destinataire).',
        },
        parameters: {
            subject: 'Modèle du sujet, par ex. « Ticket {0} : nouvelle étape ».',
            body: 'Modèle du corps, par ex. « Votre ticket {0} est passé à l\'étape {1}. »',
            format: '« text » (par défaut) ou « html ».',
            cc: 'Adresse(s) en copie, optionnelles, séparées par « , » ou « ; ».',
            bcc: 'Adresse(s) en copie cachée, optionnelles, séparées par « , » ou « ; ».',
            dryRun: 'Construire le mail sans l\'envoyer (par défaut false) — renvoie ce qui aurait été envoyé.',
        },
    },
    // ── excel ──
    LOAD_EXCEL: {
        label: 'Charger un Excel',
        description: 'Charge un document .xlsx stocké sur un nœud et renvoie un classeur Excel. À partir de là, vous pouvez LIRE (GET_EXCEL_CELL / GET_EXCEL_COLUMN / GET_EXCEL_RANGE / GET_EXCEL_ROWS / GET_EXCEL_SHEETS) et/ou REMPLIR (blocs SET_EXCEL_*) puis enregistrer avec SAVE_EXCEL_TO_NODE / EXCEL_TO_BASE64. Par défaut, le premier document .xlsx du nœud est chargé ; utilisez le paramètre « filename » pour en choisir un précis. Une « defaultColor » optionnelle (hex, sans #) est appliquée en fond de chaque cellule remplie.',
        inputs: { node: 'Le nœud portant le document .xlsx en pièce jointe.' },
        parameters: {
            filename: 'Nom du document à charger (ex. « report.xlsx »). Si omis, le premier .xlsx attaché au nœud est utilisé.',
            defaultColor: 'Couleur de fond par défaut des cellules, en hexadécimal sans « # » (ex. « E3F2FD »), appliquée à chaque cellule remplie.',
        },
    },
    GET_EXCEL_VARIABLES: {
        label: 'Lire les variables Excel',
        description: 'Renvoie la liste des noms de variables {{token}} présentes dans le modèle chargé. Utile pour découvrir ce qu\'attend un modèle avant de le remplir (à envoyer vers LOG ou FOREACH).',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
    },
    GET_EXCEL_SHEETS: {
        label: 'Lire les feuilles Excel',
        description: 'Renvoie les noms de toutes les feuilles du classeur chargé, dans l\'ordre des onglets — pratique pour découvrir les noms de feuilles avant de lire des cellules/colonnes/plages.',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
    },
    GET_EXCEL_CELL: {
        label: 'Lire une cellule Excel',
        description: 'Lit la valeur d\'une seule cellule. Indiquez la cellule via le paramètre « ref » au format « NomFeuille!Cellule » (ex. « Sheet1!B3 »). Les cellules à formule renvoient leur résultat mis en cache ; les cellules vides renvoient null.',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
        parameters: { ref: 'Référence de cellule au format « NomFeuille!Cellule », ex. « Sheet1!B3 ».' },
    },
    GET_EXCEL_COLUMN: {
        label: 'Lire une colonne Excel',
        description: 'Lit une colonne entière de haut en bas sous forme de tableau de valeurs. Paramètres : « sheet » (nom), « column » (lettre comme « B » ou index 1-based), et en option « startRow »/« endRow » (1-based, inclus ; endRow par défaut = dernière ligne utilisée) et « skipHeader » pour ignorer la première ligne. Associez deux colonnes (horodatages + valeurs) à COLUMNS_TO_TIMESERIES pour construire une série injectable.',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
        parameters: {
            sheet: 'Nom de la feuille à lire.',
            column: 'Lettre de colonne (ex. « B ») ou index 1-based (ex. 2).',
            startRow: 'Première ligne à lire (1-based). Par défaut 1.',
            endRow: 'Dernière ligne à lire (1-based, incluse). Par défaut : la dernière ligne utilisée de la feuille.',
            skipHeader: 'Ignorer la première ligne de la plage comme en-tête (par défaut false).',
        },
    },
    GET_EXCEL_RANGE: {
        label: 'Lire une plage Excel',
        description: 'Lit une plage rectangulaire sous forme de tableau 2D ligne par ligne. Indiquez la plage via le paramètre « ref » au format « NomFeuille!A1:C100 » (une référence de cellule unique renvoie un tableau 1×1). Les cellules vides renvoient null ; les cellules à formule renvoient leur résultat mis en cache.',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
        parameters: { ref: 'Référence de plage au format « NomFeuille!A1:C100 ».' },
    },
    GET_EXCEL_ROWS: {
        label: 'Lire les lignes Excel',
        description: 'Lit un tableau sous forme de liste de lignes, un objet par ligne indexé par la ligne d\'en-tête — ex. [{ "Nom": "Fuite", "Priorité": 2 }, …] — pour traiter chaque ligne avec un FOREACH (lire une cellule avec GET_PROPERTY, ou donner la ligne entière à CREATE_TICKET). Lit jusqu\'à la dernière ligne utilisée, donc les lignes ajoutées plus tard au fichier sont prises en compte ; les lignes vides sont ignorées, de même que les colonnes sans nom. « columns » ne garde que certaines colonnes et peut les renommer : « Nom=name, Priorité=priority, Local ». Les valeurs gardent leur type (nombres, dates, …) ; les cellules vides valent null ; les cellules à formule renvoient leur résultat calculé.',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
        parameters: {
            sheet: 'Feuille à lire. Par défaut : la première feuille.',
            headerRow: 'Ligne contenant les noms de colonnes (à partir de 1, 1 par défaut). Les données commencent à la ligne suivante.',
            columns: 'Colonnes à garder, séparées par des virgules, sous la forme « En-tête » ou « En-tête=clé » pour en renommer une (ex. « Nom=name, Priorité=priority, Local »). Par défaut : toutes les colonnes nommées, indexées par leur en-tête.',
        },
    },
    COLUMNS_TO_TIMESERIES: {
        label: 'Colonnes vers série temporelle',
        description: 'Associe une colonne d\'horodatages à une colonne de valeurs en une série temporelle ({ date, value }[]) prête à injecter avec INSERT_TIMESERIES. Prend 2 entrées : [horodatages, valeurs] (ex. deux sorties de GET_EXCEL_COLUMN). Les cellules au format date sont analysées automatiquement ; activez « dateIsExcelSerial » si la colonne d\'horodatages contient des numéros de série Excel bruts. Les lignes dont la date ou la valeur est illisible sont ignorées par défaut (mettez « dropInvalid » à false pour lever une erreur). La sortie est triée par date croissante.',
        inputs: {
            timestamps: 'Colonne d\'horodatages (cellules date, nombres en ms epoch, séries Excel, ou chaînes de date).',
            values: 'Colonne de valeurs numériques, alignées ligne par ligne avec les horodatages.',
        },
        parameters: {
            dateIsExcelSerial: 'Interpréter les horodatages numériques comme des numéros de série Excel (jours) plutôt que des ms epoch (par défaut false).',
            dropInvalid: 'Ignorer les lignes dont la date ou la valeur est illisible (par défaut true). Mettez false pour lever une erreur à la première ligne invalide.',
        },
    },
    SET_EXCEL_VARIABLES: {
        label: 'Remplir les variables Excel',
        description: 'Remplit les emplacements {{token}} du modèle à partir d\'un objet associant nom de variable → valeur. Les scalaires remplacent le token (les cellules ne contenant que le token conservent le type de la valeur ; les tokens intégrés dans du texte sont substitués en texte). Une valeur tableau remplit vers le bas depuis sa cellule. Renvoie le même classeur pour l\'enchaînement.',
        inputs: {
            workbook: 'Le classeur issu de LOAD_EXCEL.',
            variables: 'Objet (ou chaîne JSON) associant nom de variable → valeur (scalaire ou tableau).',
        },
    },
    SET_EXCEL_CELLS: {
        label: 'Définir des cellules Excel',
        description: 'Écrit des valeurs dans des cellules précises à partir d\'un objet dont les clés sont « NomFeuille!Cellule » (ex. « Sheet1!B3 ») et les valeurs, les valeurs de cellule. Une valeur peut aussi être un objet { « value » : <v>, « color » : « 4CAF50 », « comment » : « note » } pour colorer la cellule / y attacher une note. Renvoie le même classeur.',
        inputs: {
            workbook: 'Le classeur issu de LOAD_EXCEL.',
            cells: 'Objet (ou chaîne JSON) associant « Feuille!Cellule » → valeur ou { value, color, comment }.',
        },
    },
    SET_EXCEL_RANGE: {
        label: 'Remplir une plage Excel',
        description: 'Remplit une plage à partir d\'un tableau, en démarrant à une cellule d\'ancrage. Un tableau 1D remplit une colonne (par défaut) ou une ligne (« direction » = « row ») ; un tableau 2D remplit un bloc ligne par ligne — idéal pour les tableaux. Chaque valeur peut aussi être un objet { value, color, comment }. Renvoie le même classeur.',
        inputs: {
            workbook: 'Le classeur issu de LOAD_EXCEL.',
            values: 'Un tableau 1D ou 2D (ou chaîne JSON) de valeurs à écrire depuis l\'ancrage.',
        },
        parameters: {
            anchor: 'Cellule d\'ancrage de départ, « NomFeuille!Cellule » (ex. « Sheet1!B3 »).',
            direction: 'Pour les tableaux 1D : « column » (par défaut, vers le bas) ou « row » (vers la droite). Ignoré pour les tableaux 2D.',
        },
    },
    SET_EXCEL_COMMENTS: {
        label: 'Définir des commentaires Excel',
        description: 'Attache des commentaires (« notes » Excel) à des cellules sans modifier leurs valeurs, à partir d\'un objet associant « NomFeuille!Cellule » → texte du commentaire. Renvoie le même classeur.',
        inputs: {
            workbook: 'Le classeur issu de LOAD_EXCEL.',
            comments: 'Objet (ou chaîne JSON) associant « Feuille!Cellule » → texte du commentaire.',
        },
    },
    ADD_EXCEL_SHEET: {
        label: 'Ajouter une feuille Excel',
        description: 'Ajoute une feuille au classeur. Avec « copyFrom », duplique une feuille existante (valeurs, styles, largeurs de colonnes, hauteurs de lignes, cellules fusionnées — motif courant « une feuille par client » ; les images ne sont pas copiées). Les {{tokens}} de la feuille copiée deviennent aussi remplissables. Renvoie le même classeur.',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
        parameters: {
            name: 'Nom de la nouvelle feuille.',
            copyFrom: 'Nom optionnel d\'une feuille existante à dupliquer.',
        },
    },
    RENAME_EXCEL_SHEET: {
        label: 'Renommer une feuille Excel',
        description: 'Renomme une feuille. Lève une erreur si la feuille source est absente ou si le nouveau nom est déjà pris. Renvoie le même classeur.',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
        parameters: {
            oldName: 'Nom actuel de la feuille.',
            newName: 'Nouveau nom de la feuille.',
        },
    },
    DELETE_EXCEL_SHEET: {
        label: 'Supprimer une feuille Excel',
        description: 'Supprime une feuille du classeur par son nom. Lève une erreur si elle n\'existe pas. Renvoie le même classeur.',
        inputs: { workbook: 'Le classeur issu de LOAD_EXCEL.' },
        parameters: { name: 'Nom de la feuille à supprimer.' },
    },
    SAVE_EXCEL_TO_NODE: {
        label: 'Enregistrer l\'Excel sur un nœud',
        description: 'Génère le classeur rempli et l\'enregistre comme document sur un nœud (via le service de documentation). Prend 2 entrées : [classeur, nœud cible] et un paramètre « filename ». « ifExists » gère les conflits de nom (remplacement par défaut). Activez « preserveCharts » pour conserver les graphiques intégrés au modèle d\'origine. Renvoie le nœud cible.',
        inputs: {
            workbook: 'Le classeur rempli.',
            node: 'Le nœud auquel attacher le document .xlsx produit.',
        },
        parameters: {
            filename: 'Nom de fichier du document enregistré (ex. « report.xlsx »). « .xlsx » est ajouté s\'il manque.',
            ifExists: 'Que faire si le nœud a déjà un document du même nom : « replace » (par défaut — le remplacer), « error » (échouer sans rien écrire) ou « allow » (garder les deux, peut créer des doublons).',
            preserveCharts: 'Si vrai, restaure les graphiques du modèle d\'origine qu\'ExcelJS supprimerait sinon (par défaut : faux).',
        },
    },
    EXCEL_TO_BASE64: {
        label: 'Excel vers Base64',
        description: 'Génère le classeur rempli et le renvoie sous forme de chaîne base64 — pratique pour transmettre le rapport ailleurs (ex. POST via CURL_REQUEST, e-mail, stockage externe). Activez « preserveCharts » pour conserver les graphiques du modèle d\'origine.',
        inputs: { workbook: 'Le classeur rempli.' },
        parameters: { preserveCharts: 'Si vrai, restaure les graphiques du modèle d\'origine qu\'ExcelJS supprimerait sinon (par défaut : faux).' },
    },
    // ── alertes et notifications ──
    ALERT_DEBOUNCE: {
        label: 'Anti-rebond d\'alerte',
        description: 'Anti-rebond des alertes : dit quand notifier (vrai) au lieu de notifier à chaque run tant qu\'une condition dure. Câblez la condition (vrai = la condition d\'alerte est remplie), puis le nœud concerné (en général $node) ; branchez la sortie sur un IF dont la branche crée le ticket, envoie le mail ou appelle le webhook. Vrai quand l\'alerte se lève — après « raiseAfter » runs de suite avec la condition vraie ; quand elle retombe — après « clearAfter » runs avec la condition fausse, si « notifyOnClear » ; et tous les « repeatEvery » tant qu\'elle dure, si réglé. « cooldown » est le délai minimal entre deux notifications : une condition qui oscille ne notifie qu\'une fois, et une levée qu\'il retarde est notifiée à la fin du délai, si l\'alerte tient toujours. L\'état est gardé dans un attribut du nœud (écrit seulement quand il change). Une simulation calcule à partir de l\'état gardé sans rien écrire ; un rejeu n\'exécute pas le bloc. ALERT_STATE donne l\'état de l\'alerte et ce qui a été notifié, pour le message.',
        inputs: {
            condition: 'Si la condition d\'alerte est remplie à ce run (par ex. sortie de GREATER_THAN).',
            node: 'Le nœud concerné par l\'alerte — son état est gardé dessus. En général le nœud de travail ($node), ou un élément de FOREACH.',
        },
        parameters: {
            alertName: 'Le nom de l\'alerte — son état est gardé dans un attribut du nœud sous ce nom, par ex. « Surchauffe ». Utilisez le même nom dans ALERT_STATE ; donnez un nom à chaque alerte d\'un nœud.',
            categoryName: 'La catégorie d\'attributs où sont gardés les états d\'alerte. Par défaut « Alertes analytiques ».',
            raiseAfter: 'Runs de suite avec la condition vraie avant que l\'alerte se lève (1 par défaut : tout de suite).',
            clearAfter: 'Runs de suite avec la condition fausse avant que l\'alerte retombe (1 par défaut).',
            notifyOnClear: 'Vrai aussi quand l\'alerte retombe (faux par défaut) — ALERT_STATE dit lequel.',
            cooldown: 'Délai minimal entre deux notifications de l\'alerte, par ex. « 1h » (aucun par défaut).',
            repeatEvery: 'Tant que l\'alerte dure, notifier de nouveau à cet intervalle, par ex. « 1d » (jamais par défaut).',
        },
    },
    ALERT_STATE: {
        label: 'État d\'une alerte',
        description: 'L\'état d\'une alerte gardé par ALERT_DEBOUNCE, pour le texte de la notification : { active, since, event, lastNotified, postponed }. « event » est ce qu\'ALERT_DEBOUNCE a notifié à ce run — « raised », « cleared », « reminder » — ou null ; « since » est l\'heure où l\'alerte s\'est levée (ou est retombée), en ms. Exécutez-le après ALERT_DEBOUNCE (câblé dans « après », ou lu dans le IF que l\'alerte ouvre), avec le même nœud et le même alertName ; en simulation, il donne ce qu\'ALERT_DEBOUNCE a calculé. Une alerte jamais levée donne { active: false, since: null }.',
        inputs: { node: 'Le nœud concerné par l\'alerte — celui donné à ALERT_DEBOUNCE.' },
        parameters: {
            alertName: 'Le nom de l\'alerte, le même que dans ALERT_DEBOUNCE.',
            categoryName: 'La catégorie d\'attributs où sont gardés les états d\'alerte. Par défaut « Alertes analytiques ».',
        },
    },
    SEND_WEBHOOK: {
        label: 'Envoyer un webhook',
        description: 'Envoie une notification à un webhook : un canal de discussion (Teams, Slack, Mattermost, Google Chat — « format » text envoie { "text": message }) ou tout service qui reçoit du JSON (« format » json). {0} dans « message » est remplacé par la première entrée câblée, {1} par la deuxième, etc. ; en json, chaque valeur est écrite en JSON (le texte entre guillemets), et sans « message » la première entrée est le corps. POST par défaut. L\'URL du webhook contient en général son secret : elle est gardée dans l\'analytique, lisible par qui peut l\'ouvrir. Échoue sur une erreur réseau ou une réponse autre que 2xx. Placez-le derrière ALERT_DEBOUNCE pour qu\'il ne poste pas à chaque run ; activez « dryRun » pour construire la requête sans l\'envoyer. Renvoie { sent, status, response }.',
        inputs: { values: 'Valeurs de {0}, {1}, … dans le message, dans l\'ordre de câblage — ou, en json sans message, le corps.' },
        parameters: {
            url: 'L\'URL du webhook (https://…), donnée par la messagerie ou le service.',
            format: '« text » (par défaut) : { "text": message }, pour les messageries. « json » : le message est un modèle JSON, ou la première entrée est le corps.',
            message: 'Le message, par ex. « Surchauffe dans {0} : {1} °C ». En json, un modèle JSON : {"room": {0}, "value": {1}}.',
            textField: 'En text, le champ qui porte le message (« text » par défaut ; « content » pour Discord).',
            method: 'POST (par défaut) ou PUT.',
            headers: 'En-têtes en plus, un « Nom: valeur » par ligne (par ex. un Authorization que le service demande).',
            timeoutMs: 'Temps d\'attente de la réponse, en millisecondes (10000 par défaut).',
            dryRun: 'Construire la requête sans l\'envoyer (faux par défaut) — renvoie ce qui aurait été envoyé.',
        },
    },
    // ── macros ──
    MACRO: {
        label: 'Macro',
        description: 'Appelle une macro : un workflow défini une fois dans le BOS et partagé par toutes les analyses. Le bloc nomme la macro (« macro »), relie ses entrées par leur nom (« macroInputs » : nom de l\'entrée → ref) et règle ses paramètres (« parameters », ou « parameterInputs » pour un paramètre donné par un bloc) ; sa sortie est celle du bloc de sortie de la macro. La macro s\'exécute telle qu\'elle est au moment du run : la modifier modifie tous les blocs qui l\'appellent. Ses blocs tournent dans leur propre portée — ils lisent les entrées et les paramètres de la macro et le nœud de travail (« $node »), pas les blocs autour du bloc MACRO. Géré par l\'exécuteur du DAG — ce run() n\'est jamais appelé directement.',
    },
    MACRO_INPUT: {
        label: 'Entrée de macro',
        description: 'Dans une macro seulement : déclare une entrée de la macro, et donne ce que le bloc qui appelle la macro y a relié. « name » est le nom par lequel l\'appelant la relie ; « type » est ce qu\'elle accepte (le lien de l\'appelant est contrôlé, comme ceux des blocs qu\'elle alimente ici). Une entrée « optional » peut rester non reliée : elle ne donne alors rien. « position » range les entrées sur le bloc MACRO (1, 2, 3…).',
        parameters: {
            name: 'Le nom de l\'entrée, unique dans la macro : c\'est par lui qu\'un bloc MACRO la relie.',
            type: 'Le type accepté (« any » par défaut).',
            description: 'Ce qu\'il faut y relier, affiché sur le bloc MACRO.',
            optional: 'Vrai quand la macro tourne sans elle (faux par défaut : un bloc MACRO doit la relier).',
            position: 'Sa place parmi les entrées du bloc MACRO (1 en premier). Les entrées sans position viennent après, dans l\'ordre de déclaration.',
        },
    },
    MACRO_PARAMETER: {
        label: 'Paramètre de macro',
        description: 'Dans une macro seulement : déclare un paramètre de la macro, et donne la valeur que le bloc qui appelle la macro lui a réglée (ou qu\'un bloc lui donne) — sa valeur « default » quand l\'appelant l\'a laissé vide. Branchez-le sur le paramètre d\'un bloc de la macro (« parameterInputs »), ou sur une entrée. « choices » limite les valeurs (« a, b, c ») ; « required » refuse un appelant qui le laisse vide quand il n\'y a pas de valeur par défaut.',
        parameters: {
            name: 'Le nom du paramètre, unique dans la macro : c\'est par lui qu\'un bloc MACRO le règle.',
            type: 'Un texte, un nombre ou vrai / faux (« string » par défaut).',
            default: 'La valeur quand l\'appelant le laisse vide.',
            description: 'Ce qu\'il règle, affiché sur le bloc MACRO.',
            choices: 'Les valeurs permises, séparées par des virgules (« a, b, c »). Vide : toute valeur.',
            required: 'Vrai quand l\'appelant doit le régler (faux par défaut).',
            position: 'Sa place parmi les paramètres du bloc MACRO (1 en premier).',
        },
    },
};
//# sourceMappingURL=fr.js.map