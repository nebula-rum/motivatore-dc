import type { Meal, Recipe } from "./api.ts";

/** Simple recipes offered to everyone, for one portion. Calories and protein are estimates from common food tables. */
export type Idea = Omit<Recipe, "id" | "favorite">;
const idea = (meal: Meal, name: string, minutes: number, portable: boolean, kcal: number, protein_g: number, ingredients: string, steps: string): Idea =>
  ({ meal, name, minutes, portable, kcal, protein_g, ingredients: ingredients.split(", ").join("\n"), steps });

export const IDEAS: Idea[] = [
  idea("colazione", "Yogurt, avena e mela", 3, false, 550, 33, "250 g yogurt greco magro, 60 g fiocchi d'avena, 1 mela, 15 g noci", "Taglia la mela e mescola tutto in una ciotola."),
  idea("colazione", "Avena della sera prima", 5, true, 490, 26, "60 g fiocchi d'avena, 200 ml latte, 100 g yogurt greco magro, 1 banana", "La sera mescola avena, latte e yogurt in un barattolo e mettilo in frigo.\nLa mattina aggiungi la banana."),
  idea("colazione", "Pane, uova e frutta", 8, false, 450, 21, "2 uova, 90 g pane integrale, 1 mela", "Tosta il pane.\nCuoci le uova in padella antiaderente e mangia la mela a parte."),
  idea("pranzo", "Pasta fredda al tonno", 15, true, 640, 42, "100 g pasta, 110 g tonno al naturale, 200 g pomodorini, 15 g olio d'oliva", "Cuoci la pasta e raffreddala sotto l'acqua.\nAggiungi pomodorini, tonno sgocciolato e olio.\nSi conserva in frigo fino a 2 giorni."),
  idea("pranzo", "Farro, ceci e mozzarella", 15, true, 725, 37, "80 g farro precotto, 120 g ceci in barattolo, 80 g mozzarella, 150 g pomodorini, 10 g olio d'oliva", "Cuoci il farro e raffreddalo.\nSciacqua i ceci e unisci tutto.\nSi conserva in frigo fino a 2 giorni: la mozzarella mettila la mattina."),
  idea("pranzo", "Panino con bresaola", 5, true, 640, 46, "140 g pane integrale, 80 g bresaola, 20 g grana, 50 g rucola, 10 g olio d'oliva", "Farcisci il pane e avvolgilo stretto."),
  idea("pranzo", "Couscous, pollo e zucchine", 15, true, 560, 42, "80 g couscous, 130 g petto di pollo, 200 g zucchine, 10 g olio d'oliva", "Copri il couscous con acqua bollente e aspetta 5 minuti.\nCuoci bene pollo e zucchine a pezzetti in padella, poi unisci.\nSi conserva in frigo fino a 2 giorni."),
  idea("pranzo", "Piadina con uova e hummus", 12, true, 615, 26, "1 piadina, 2 uova, 60 g hummus, 50 g insalata", "Fai sode le uova in 9 minuti.\nSpalma l'hummus, aggiungi uova e insalata e arrotola."),
  idea("pranzo", "Insalata di lenticchie e feta", 5, true, 715, 36, "200 g lenticchie in barattolo, 80 g feta, 200 g pomodorini, 80 g pane integrale, 10 g olio d'oliva", "Sciacqua le lenticchie e unisci feta, pomodorini e olio.\nPorta il pane a parte."),
  idea("cena", "Frittata di zucchine", 15, false, 680, 38, "3 uova, 200 g zucchine, 20 g grana, 100 g pane integrale, 10 g olio d'oliva", "Cuoci le zucchine a rondelle in padella.\nVersa le uova sbattute con il grana e gira dopo 4 minuti."),
  idea("cena", "Merluzzo e patate al forno", 35, false, 640, 52, "250 g merluzzo surgelato, 350 g patate, 200 g pomodorini, 15 g olio d'oliva", "Taglia le patate sottili e inforna a 200 gradi per 20 minuti.\nAggiungi il merluzzo scongelato e i pomodorini per altri 15.\nDi lavoro sono circa 10 minuti."),
  idea("cena", "Pollo e verdure in padella", 15, false, 695, 61, "200 g petto di pollo, 300 g verdure miste surgelate, 100 g pane integrale, 15 g olio d'oliva", "Cuoci le verdure con l'olio per 8 minuti.\nAggiungi il pollo a strisce e finisci quando è cotto anche dentro."),
  idea("cena", "Riso, tacchino e piselli", 20, false, 680, 49, "90 g riso, 150 g tacchino, 150 g piselli surgelati, 10 g olio d'oliva", "Mentre il riso cuoce, prepara tacchino e piselli in padella.\nUnisci tutto."),
  idea("cena", "Minestrone con fagioli", 20, false, 670, 33, "350 g minestrone surgelato, 150 g fagioli in barattolo, 100 g pane integrale, 20 g grana, 10 g olio d'oliva", "Cuoci il minestrone come scritto sulla busta.\nAggiungi i fagioli sciacquati negli ultimi 5 minuti, poi grana e olio."),
  idea("spuntino", "Banana e yogurt", 1, true, 195, 16, "1 banana, 150 g yogurt greco magro", "Va bene anche dopo l'allenamento."),
  idea("spuntino", "Mela e mandorle", 1, true, 230, 5, "1 mela, 25 g mandorle", "Pesa le mandorle una volta, poi usa sempre la stessa manciata."),
];

export const SET_IDEAS: { name: string; note: string; recipes: string[] }[] = [
  { name: "Ufficio, pranzo da casa", note: "Colazione e pranzo si preparano la sera prima, in circa 20 minuti.", recipes: ["Avena della sera prima", "Pasta fredda al tonno", "Mela e mandorle", "Pollo e verdure in padella"] },
  { name: "Ufficio, zero tempo", note: "Per la mattina di corsa: a pranzo non si cucina nulla.", recipes: ["Yogurt, avena e mela", "Panino con bresaola", "Mela e mandorle", "Minestrone con fagioli"] },
  { name: "Lavoro e allenamento la sera", note: "Banana e yogurt vanno bene prima o dopo l'allenamento.", recipes: ["Pane, uova e frutta", "Farro, ceci e mozzarella", "Banana e yogurt", "Riso, tacchino e piselli"] },
];
