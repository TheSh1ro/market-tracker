<template>
  <article class="panel detail-panel privacy">
    <h1>Privacidade</h1>
    <p>
      Você pode consultar o Mercado sem criar uma conta. O Market Tracker usa sua conta
      exclusivamente para oferecer recursos como ativos fixados e carteira.
    </p>
    <h2>Login com Google</h2>
    <p>
      Ao entrar, o Google fornece ao Supabase os dados básicos do seu perfil, como identificador,
      nome e e-mail. O Market Tracker usa esses dados para autenticar você e vincular a sua conta
      aos seus registros.
    </p>
    <h2>Carteira e favoritos</h2>
    <p>
      As posições, operações, proventos e favoritos que você registra ficam associados à sua conta
      no Supabase. Você pode excluir seus lançamentos e remover seus favoritos na plataforma. Para
      solicitar a exclusão da conta e dos registros associados, use o contato de suporte que aparece
      na tela de consentimento do Google.
    </p>
    <h2>Serviços usados</h2>
    <p>
      A Vercel hospeda a aplicação. A ficha do ativo incorpora um gráfico do TradingView, que recebe
      as informações técnicas necessárias para carregar o gráfico. As consultas de cotações ao
      Capital Agora são feitas pelo servidor usando apenas os códigos dos ativos.
    </p>
    <h2>Dados neste navegador</h2>
    <p>
      O navegador guarda as informações de sessão e a preferência de tema. Você pode sair da conta
      pelo menu do site e apagar os dados locais nas configurações do navegador.
    </p>
  </article>
</template>

<style scoped>
.privacy {
  max-width: 760px;
  margin-inline: auto;
  padding: clamp(20px, 4vw, 36px);
}
.privacy h2 {
  margin-top: 24px;
}
.privacy p {
  margin-top: 8px;
  color: var(--muted);
  line-height: 1.6;
}
</style>
