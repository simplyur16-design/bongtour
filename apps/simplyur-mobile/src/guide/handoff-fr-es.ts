import type { SimplyurGuideMessages } from '@/src/guide/guide-types';

/** Install guide — French / Spanish (same facts as handoff-en; written natively, no supplier names). */
export const GUIDE_FR_HANDOFF: SimplyurGuideMessages = {
  title: 'Installer votre eSIM',
  intro:
    "Ce guide suit exactement le parcours du site et de l'application Simply UR : les étapes ci-dessous sont celles que vous verrez en installant votre eSIM pour la Corée.",
  phaseBanner:
    'Déjà disponible : forfaits Corée, paiement dans l’app, guide d’installation et Mon eSIM (QR + consommation) après connexion.',
  flowPhaseNote:
    'Déjà disponible : forfaits Corée, paiement dans l’app, guide d’installation et Mon eSIM (QR + consommation) après connexion.',
  tabs: { precheck: 'Avant de commencer', iphone: 'iPhone', android: 'Android' },
  stepsTitle: 'Étapes d’installation',
  faqTitle: 'FAQ — eSIM Corée',
  supportHint: 'Une question ? Contactez le service client dans Réglages (9 h–18 h, heure coréenne).',
  devicesLinkLabel: 'Appareils compatibles',
  quickSteps: [],
  precheckBlocks: [],
  precheckFaq: [],
  iphoneSteps: [],
  androidSteps: [],
  commonFaq: [],
  precheckCards: [
    {
      title: 'Vérifier la compatibilité',
      body: 'Votre téléphone doit être compatible eSIM et désimlocké.',
      bullets: [
        'iPhone compatible eSIM (XS/XR ou plus récent) ou Android haut de gamme (2020 ou plus récent)',
        'Désimlocké par votre opérateur actuel',
      ],
      linkLabel: 'Appareils compatibles',
    },
    {
      title: 'Utiliser une connexion stable',
      body: 'Installez votre eSIM en Wi‑Fi pour que tout se passe sans accroc.',
      bullets: ['Évitez d’installer avec des données mobiles faibles'],
      note: 'L’installation a été interrompue ? Vous pouvez réessayer avec le même code QR.',
    },
    {
      title: 'Quand installer',
      body: 'Vous pouvez l’installer avant même de partir.',
      bullets: [
        'La validité du forfait démarre à votre première connexion à un réseau en Corée, pas au moment de l’installation',
        'Gardez votre code QR / e-mail de commande jusqu’à la fin du voyage',
      ],
    },
  ],
  iphoneStepCards: [
    {
      title: '1. Recevoir votre eSIM',
      bullets: [
        'Après avoir choisi un forfait, retrouvez votre code QR et les infos d’activation dans votre e-mail et sur votre page de commande Simply UR.',
      ],
    },
    {
      title: '2. Installer l’eSIM',
      mockRows: [
        { label: 'Réglages', value: 'Données cellulaires' },
        { label: 'Données cellulaires', value: 'Ajouter une eSIM', highlight: true },
        { label: 'Configurer le forfait', value: 'Utiliser un code QR', highlight: true },
      ],
      bullets: [
        'Réglages → Données cellulaires → Ajouter une eSIM → Utiliser un code QR, puis scannez le code de votre commande',
        'Touchez Continuer, puis OK : votre eSIM Simply UR est installée',
      ],
      note: 'Pas d’appareil photo sous la main ? Touchez « Saisir les informations manuellement » et entrez l’adresse SM-DP+ et le code d’activation indiqués sur votre page de commande.',
    },
    {
      title: '3. Activer en Corée',
      mockRows: [
        { label: 'Données cellulaires', value: 'Simply UR', highlight: true },
        { label: 'Itinérance des données', value: 'Activée', highlight: true },
        { label: 'Autoriser le changement de données', value: 'Désactivé' },
      ],
      bullets: [
        'À l’arrivée, allez dans Réglages → Données cellulaires et choisissez votre ligne Simply UR pour les données',
        'Activez l’itinérance des données pour cette ligne',
        'Désactivez « Autoriser le changement de données cellulaires » pour que le téléphone ne repasse pas en douce sur les données de votre SIM habituelle (et ses frais d’itinérance)',
      ],
    },
    {
      title: '4. Supprimer après le voyage',
      bullets: ['Réglages → Données cellulaires → ligne Simply UR → Supprimer l’eSIM'],
    },
  ],
  androidStepCards: [
    {
      title: '1. Recevoir votre eSIM',
      bullets: [
        'Après avoir choisi un forfait, retrouvez votre code QR et les infos d’activation dans votre e-mail et sur votre page de commande Simply UR.',
      ],
    },
    {
      title: '2. Installer l’eSIM',
      mockRows: [
        { label: 'Paramètres', value: 'Connexions' },
        { label: 'Connexions', value: 'Gestionnaire de cartes SIM', highlight: true },
        { label: 'Gestionnaire de cartes SIM', value: 'Ajouter une eSIM', highlight: true },
      ],
      bullets: [
        'Paramètres → Connexions → Gestionnaire de cartes SIM → Ajouter une eSIM → « Scanner le code QR de l’opérateur », puis scannez le code de votre commande',
        'Touchez Ajouter pour terminer : votre eSIM Simply UR est installée',
      ],
      note: 'Les noms de menus varient un peu selon la marque (par ex. « Réseau et Internet → SIM » sur Pixel), mais c’est toujours dans les réglages réseau/SIM. Pas d’appareil photo ? Utilisez plutôt « Saisir le code d’activation ».',
    },
    {
      title: '3. Activer en Corée',
      mockRows: [
        { label: 'Données mobiles', value: 'Simply UR', highlight: true },
        { label: 'Changement de données', value: 'Désactivé' },
      ],
      bullets: [
        'À l’arrivée, allez dans Paramètres → Connexions → Gestionnaire de cartes SIM → Données mobiles, choisissez votre eSIM Simply UR puis touchez Appliquer',
        'Laissez « Changement de données » désactivé pour que le téléphone ne repasse pas sur les données de votre SIM habituelle',
      ],
    },
    {
      title: '4. Supprimer après le voyage',
      bullets: ['Paramètres → Connexions → Gestionnaire de cartes SIM → Simply UR → Supprimer'],
    },
  ],
  faqItems: [
    {
      q: 'Dois-je retirer ma SIM physique ?',
      a: 'Non. L’eSIM fonctionne en plus de votre SIM actuelle : les deux peuvent rester actives en même temps.',
    },
    {
      q: 'Est-ce que je garde mon numéro habituel ?',
      a: 'Oui. Simply UR fournit uniquement des données ; les appels et SMS restent sur votre ligne d’origine.',
    },
    {
      q: 'Quand mon forfait démarre-t-il vraiment ?',
      a: 'Dès votre première connexion à un réseau en Corée, pas au moment où vous installez l’eSIM.',
    },
    {
      q: 'Puis-je l’installer avant de partir ?',
      a: 'Oui, quand vous voulez après l’achat. N’activez simplement pas la ligne avant d’atterrir en Corée.',
    },
    {
      q: 'Et si le code QR ne se scanne pas ?',
      a: 'Utilisez la saisie manuelle avec l’adresse SM-DP+ et le code d’activation de votre commande, ou contactez le service client. Un code QR ne sert en général qu’une seule fois.',
    },
    {
      q: 'Mon téléphone est-il compatible ?',
      a: 'La plupart des iPhone XS/XR et plus récents, ainsi que la plupart des Android haut de gamme depuis 2020, sont compatibles eSIM. Vérifiez le vôtre dans Appareils compatibles.',
    },
    {
      q: 'Que se passe-t-il si je n’ai plus de données ?',
      a: 'Vous pouvez choisir un nouveau forfait dans Trouver mon eSIM. La recharge du forfait en cours n’est pas encore disponible.',
    },
    {
      q: 'Puis-je utiliser ce forfait hors de Corée ?',
      a: 'Non, les forfaits Simply UR s’utilisent uniquement en Corée.',
    },
  ],
};

export const GUIDE_ES_HANDOFF: SimplyurGuideMessages = {
  title: 'Cómo instalar tu eSIM',
  intro:
    'Esta guía sigue el mismo recorrido que la web y la app de Simply UR, así que los pasos de abajo son justo lo que verás al configurar tu eSIM para Corea.',
  phaseBanner:
    'Ya disponible: planes de Corea, pago en la app, guía de instalación y Mi eSIM (QR + consumo) tras iniciar sesión.',
  flowPhaseNote:
    'Ya disponible: planes de Corea, pago en la app, guía de instalación y Mi eSIM (QR + consumo) tras iniciar sesión.',
  tabs: { precheck: 'Antes de empezar', iphone: 'iPhone', android: 'Android' },
  stepsTitle: 'Pasos de instalación',
  faqTitle: 'Preguntas frecuentes — eSIM Corea',
  supportHint: '¿Dudas? Contacta con atención al cliente en Ajustes (9:00–18:00, hora de Corea).',
  devicesLinkLabel: 'Móviles compatibles',
  quickSteps: [],
  precheckBlocks: [],
  precheckFaq: [],
  iphoneSteps: [],
  androidSteps: [],
  commonFaq: [],
  precheckCards: [
    {
      title: 'Comprueba la compatibilidad',
      body: 'Tu móvil tiene que ser compatible con eSIM y estar libre.',
      bullets: [
        'iPhone compatible con eSIM (XS/XR o posterior) o Android de gama alta (2020 o posterior)',
        'Liberado por tu operador actual',
      ],
      linkLabel: 'Móviles compatibles',
    },
    {
      title: 'Usa una conexión estable',
      body: 'Instala la eSIM con Wi‑Fi para que todo vaya fluido.',
      bullets: ['Evita instalarla con datos móviles flojos'],
      note: '¿Se cortó la instalación? Puedes volver a intentarlo con el mismo código QR.',
    },
    {
      title: 'Cuándo instalarla',
      body: 'Puedes instalarla incluso antes de salir de casa.',
      bullets: [
        'La validez del plan empieza la primera vez que te conectas a una red en Corea, no al instalarla',
        'Guarda tu código QR / correo del pedido hasta que termine el viaje',
      ],
    },
  ],
  iphoneStepCards: [
    {
      title: '1. Recibe tu eSIM',
      bullets: [
        'Después de elegir un plan, busca tu código QR y los datos de activación en tu correo y en la página de tu pedido de Simply UR.',
      ],
    },
    {
      title: '2. Instala la eSIM',
      mockRows: [
        { label: 'Ajustes', value: 'Datos móviles' },
        { label: 'Datos móviles', value: 'Añadir eSIM', highlight: true },
        { label: 'Configurar plan', value: 'Usar código QR', highlight: true },
      ],
      bullets: [
        'Ajustes → Datos móviles → Añadir eSIM → Usar código QR, y escanea el código de tu pedido',
        'Toca Continuar y luego OK: tu eSIM de Simply UR ya está instalada',
      ],
      note: '¿No puedes usar la cámara? Toca «Introducir datos manualmente» y escribe la dirección SM-DP+ y el código de activación que aparecen en la página de tu pedido.',
    },
    {
      title: '3. Actívala en Corea',
      mockRows: [
        { label: 'Datos móviles', value: 'Simply UR', highlight: true },
        { label: 'Itinerancia de datos', value: 'Activada', highlight: true },
        { label: 'Permitir alternar datos', value: 'Desactivado' },
      ],
      bullets: [
        'Al aterrizar, ve a Ajustes → Datos móviles y elige tu línea Simply UR para los datos',
        'Activa la itinerancia de datos en esa línea',
        'Desactiva «Permitir alternar datos móviles» para que el móvil no vuelva sin avisar a los datos de tu SIM de siempre (y a sus cargos de itinerancia)',
      ],
    },
    {
      title: '4. Elimínala después del viaje',
      bullets: ['Ajustes → Datos móviles → línea Simply UR → Eliminar eSIM'],
    },
  ],
  androidStepCards: [
    {
      title: '1. Recibe tu eSIM',
      bullets: [
        'Después de elegir un plan, busca tu código QR y los datos de activación en tu correo y en la página de tu pedido de Simply UR.',
      ],
    },
    {
      title: '2. Instala la eSIM',
      mockRows: [
        { label: 'Ajustes', value: 'Conexiones' },
        { label: 'Conexiones', value: 'Administrador de tarjetas SIM', highlight: true },
        { label: 'Administrador de tarjetas SIM', value: 'Añadir eSIM', highlight: true },
      ],
      bullets: [
        'Ajustes → Conexiones → Administrador de tarjetas SIM → Añadir eSIM → «Escanear código QR del proveedor», y escanea el código de tu pedido',
        'Toca Añadir para terminar: tu eSIM de Simply UR ya está instalada',
      ],
      note: 'Los nombres de los menús cambian un poco según la marca (por ejemplo, «Redes e Internet → SIM» en Pixel), pero siempre están en los ajustes de red/SIM. ¿Sin cámara? Usa «Introducir código de activación».',
    },
    {
      title: '3. Actívala en Corea',
      mockRows: [
        { label: 'Datos móviles', value: 'Simply UR', highlight: true },
        { label: 'Cambio de datos', value: 'Desactivado' },
      ],
      bullets: [
        'Al aterrizar, ve a Ajustes → Conexiones → Administrador de tarjetas SIM → Datos móviles, elige tu eSIM de Simply UR y toca Aplicar',
        'Deja «Cambio de datos» desactivado para que el móvil no vuelva a los datos de tu SIM de siempre',
      ],
    },
    {
      title: '4. Elimínala después del viaje',
      bullets: ['Ajustes → Conexiones → Administrador de tarjetas SIM → Simply UR → Eliminar'],
    },
  ],
  faqItems: [
    {
      q: '¿Tengo que quitar mi SIM física?',
      a: 'No. La eSIM funciona junto a tu SIM actual: las dos pueden estar activas a la vez.',
    },
    {
      q: '¿Conservo mi número de siempre?',
      a: 'Sí. Simply UR solo da datos; las llamadas y los SMS siguen en tu línea de siempre.',
    },
    {
      q: '¿Cuándo empieza a contar mi plan?',
      a: 'En cuanto te conectas por primera vez a una red en Corea, no cuando instalas la eSIM.',
    },
    {
      q: '¿Puedo instalarla antes de salir de casa?',
      a: 'Sí, cuando quieras después de comprarla. Eso sí, no actives la línea hasta aterrizar en Corea.',
    },
    {
      q: '¿Y si el código QR no se escanea?',
      a: 'Usa la instalación manual con la dirección SM-DP+ y el código de activación de tu pedido, o contacta con atención al cliente. Normalmente cada código QR solo se puede usar una vez.',
    },
    {
      q: '¿Mi móvil es compatible?',
      a: 'La mayoría de los iPhone XS/XR o posteriores y casi todos los Android de gama alta desde 2020 son compatibles con eSIM. Compruébalo en Móviles compatibles.',
    },
    {
      q: '¿Qué pasa si me quedo sin datos?',
      a: 'Puedes elegir un plan nuevo en Encontrar mi eSIM. Recargar el plan actual todavía no es posible.',
    },
    {
      q: '¿Puedo usar este plan fuera de Corea?',
      a: 'No, los planes de Simply UR solo funcionan dentro de Corea.',
    },
  ],
};
