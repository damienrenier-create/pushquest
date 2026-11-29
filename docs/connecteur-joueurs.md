# Connecteur Claude des joueurs

Encoder ses séries en parlant à Claude (« 3 séries de 20 pompes », « hier 50 squats »).

1. Dans Claude (site ou appli) : Réglages → Connecteurs → Ajouter un connecteur personnalisé.
2. Nom : `PushQuest` ; adresse : `https://pushquest.vercel.app/api/mcp/joueur`.
3. « Se connecter » : pseudo (ou e-mail) + code PushQuest choisi à l'inscription, puis « Autoriser ».

Chacun n'agit que sur son propre compte. Code : `src/lib/mcp/player/`.
