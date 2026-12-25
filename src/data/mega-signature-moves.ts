export interface MegaSignatureMoveConfig {
  /** ID único do golpe na tabela PokemonMove (ex: "FRENZY_PLANT_PLUS") */
  moveId: string;
  /** Nome exibido somente leitura na interface */
  name: string;
  /** Tipo do golpe (grass, fire, flying, etc.) */
  type: string;
}

/**
 * Mapeamento gerenciado exclusivamente pelo sistema: speciesId -> 3º golpe fixo da Mega.
 * O jogador nunca escolhe este campo; o backend e a UI leem direto daqui/banco.
 */
export const MEGA_SIGNATURE_MOVES: Record<string, MegaSignatureMoveConfig> = {
  // Exemplos iniciais — adicione ou ajuste conforme as regras oficiais do Pokémon GO:
  venusaur_mega: {
    moveId: "SLUDGE_BOMB_PLUS",
    name: "Sludge Bomb+",
    type: "poison",
  },
  charizard_mega_x: {
    moveId: "DRAGON_CLAW_PLUS",
    name: "Dragon Claw+",
    type: "dragon",
  },
  charizard_mega_y: {
    moveId: "FIRE_BLAST_PLUS",
    name: "Fire Blast+",
    type: "fire",
  },
  blastoise_mega: {
    moveId: "HYDRO_CANNON_PLUS",
    name: "Hydro Cannon+",
    type: "water",
  },
};