# Aventura do Biu

Jogo de plataforma 2D feito com HTML, CSS e JavaScript puro, sem bibliotecas.
O Biu é um robozinho laranja que precisa atravessar dois mundos e chegar ao portal perdido.

## Como jogar

Abra o arquivo `index.html` no navegador. Não precisa instalar nada.

| Tecla | Ação |
| --- | --- |
| ← → ou A D | Andar |
| Espaço, ↑ ou W | Pular (segure para pular mais alto) |
| P ou Esc | Pausar |
| M | Liga/desliga o som |

No celular aparecem botões na tela.

## Regras

- Pise em cima das gosmas roxas e dos besouros azuis para derrotá-los.
- Bata a cabeça nos tijolos para quebrar e nos cristais roxos para ganhar moedas.
- Molas vermelhas jogam você bem alto.
- A cada 50 moedas você ganha uma vida.
- Cuidado com os espinhos e os buracos.
- Chegue ao portal colorido antes do tempo acabar.

## Arquivos

- `index.html`: a página do jogo
- `style.css`: o visual da página
- `game.js`: toda a lógica do jogo (física, fases, inimigos, desenho e som)

As fases ficam no começo do `game.js`, na lista `LEVELS`. Dá para criar fases novas usando
funções como `ground`, `plat`, `coins`, `slime` e `goal`.
