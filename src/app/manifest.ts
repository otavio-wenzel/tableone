import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Table One — Torneios de Pokémon GO",
    short_name: "Table One",
    description:
      "Gerenciador de torneios, ligas, equipes e estatísticas de metagame para Pokémon GO PvP.",
    start_url: "/tournaments",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    orientation: "portrait",
  };
}