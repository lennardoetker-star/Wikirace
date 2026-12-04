// Bekannte, gut verlinkte Artikel für die Zufallsauswahl (Titel der deutschen Wikipedia).
// Alle Titel wurden gegen die Wikipedia geprüft: existieren, keine Weiterleitung, keine Begriffsklärung.
// Für die englische Wikipedia werden sie automatisch übersetzt.
window.ARTICLES = {
  // Musik: Bands, Sänger, Rapper, Komponisten (88)
  music: [
    "ABBA", "AC/DC", "Adele (Sängerin)", "Apache 207", "Ariana Grande", "Avicii", "Beyoncé", "Billie Eilish",
    "Bob Marley", "Bon Jovi", "Bruce Springsteen", "Bruno Mars", "BTS (Band)", "Capital Bra", "Coldplay", "Daft Punk",
    "David Bowie", "David Guetta", "Die Toten Hosen", "Die Ärzte", "Drake (Rapper)", "Dua Lipa", "Ed Sheeran",
    "Elton John", "Elvis Presley", "Eminem", "Eurovision Song Contest", "Falco", "Frank Sinatra", "Freddie Mercury",
    "Grammy Awards", "Green Day", "Guns N’ Roses", "Harry Styles", "Helene Fischer", "Herbert Grönemeyer",
    "Imagine Dragons", "Jay-Z", "Johann Sebastian Bach", "Johnny Cash", "Justin Bieber", "Kanye West", "Katy Perry",
    "Kendrick Lamar", "Kraftwerk (Band)", "Lady Gaga", "Lana Del Rey", "Led Zeppelin", "Linkin Park",
    "Ludwig van Beethoven", "Madonna (Künstlerin)", "Mariah Carey", "Mark Forster", "Maroon 5", "Metallica",
    "Michael Jackson", "Miley Cyrus", "Modern Talking", "Nena", "Nirvana (US-amerikanische Band)", "Olivia Rodrigo",
    "One Direction", "Peter Fox", "Pink Floyd", "Post Malone", "Queen (Band)", "Radiohead", "Rammstein",
    "Red Hot Chili Peppers", "Rihanna", "Robbie Williams", "Sabrina Carpenter", "Scooter (Band)", "Scorpions",
    "Shakira", "Sido", "Snoop Dogg", "Taylor Swift", "The Beatles", "The Rolling Stones", "The Weeknd", "Tokio Hotel",
    "Travis Scott (Rapper)", "Tupac Shakur", "U2 (Band)", "Udo Lindenberg", "Whitney Houston",
    "Wolfgang Amadeus Mozart"
  ],
  // Film & Serie: Filme, Serien, Regisseure, Figuren, Games (80)
  film: [
    "Aladdin (1992)", "Alfred Hitchcock", "Avatar – Aufbruch nach Pandora", "Avengers: Endgame", "Babylon Berlin",
    "Barbie (Film)", "Batman", "Breaking Bad", "Bridgerton", "Casablanca (Film)", "Charlie Chaplin",
    "Christopher Nolan", "Dark (Fernsehserie)", "Das Boot (Film)", "Der Herr der Ringe (Filmtrilogie)",
    "Der König der Löwen (1994)", "Der Pate (Film)", "Der weiße Hai", "Der Zauberer von Oz (1939)",
    "Die Eiskönigin – Völlig unverfroren", "Die Schöne und das Biest (1991)", "Die Simpsons", "Die Sopranos",
    "Doctor Who", "E.T. – Der Außerirdische", "Fast & Furious (Filmreihe)", "Fight Club (Film)", "Findet Nemo",
    "Forrest Gump", "Fortnite", "Friends", "Game of Thrones", "Ghostbusters – Die Geisterjäger", "Good Bye, Lenin!",
    "Grand Theft Auto", "Harry Potter (Filmreihe)", "Haus des Geldes", "Hollywood", "Ice Age", "Inception",
    "Indiana Jones", "James Bond", "Jurassic Park", "Lola rennt", "Marvel Cinematic Universe", "Matrix (Film)",
    "Micky Maus", "Minecraft", "Minions", "Mission: Impossible (Filmreihe)", "Oppenheimer (2023)", "Oscar",
    "Pirates of the Caribbean", "Pixar", "Pokémon", "Pulp Fiction", "Quentin Tarantino", "Rocky", "Schindlers Liste",
    "Sherlock (Fernsehserie)", "Shining (1980)", "Shrek – Der tollkühne Held", "Spider-Man", "SpongeBob Schwammkopf",
    "Squid Game", "Star Trek", "Star Wars", "Steven Spielberg", "Stranger Things", "Super Mario", "Superman",
    "Tatort (Fernsehreihe)", "Terminator (Film)", "The Last of Us", "The Walking Dead (Fernsehserie)",
    "Titanic (1997)", "Toy Story", "Walt Disney", "Wednesday (Fernsehserie)", "Zurück in die Zukunft"
  ],
  // Firmen: große Unternehmen und Marken (84)
  companies: [
    "Adidas", "Airbnb", "Airbus", "Aldi", "Alfred Ritter (Unternehmen)", "Alibaba Group", "Allianz SE", "Amazon",
    "Apple", "Audi", "BASF", "Bayer AG", "BMW", "Boeing", "Burger King", "Coca-Cola", "Continental AG",
    "Deutsche Bahn", "Deutsche Post AG", "Deutsche Telekom", "dm-drogerie markt", "Facebook", "Ferrari",
    "Ferrero (Unternehmen)", "Ford", "General Motors", "Google", "Gucci", "Haribo", "Huawei", "Hugo Boss", "IKEA",
    "Instagram", "Intel", "Kinder Überraschung", "Lamborghini", "Lego", "Lidl", "Louis Vuitton", "Lufthansa", "Mattel",
    "McDonald’s", "Mercedes-Benz Group", "Meta Platforms", "Microsoft", "Milka", "Nestlé", "Netflix",
    "Nike (Unternehmen)", "Nintendo", "Nivea", "Nutella", "Nvidia", "OpenAI", "PayPal", "PepsiCo", "Playmobil",
    "Porsche", "Pringles", "Puma (Sportartikelhersteller)", "Red Bull", "Rewe Group", "Robert Bosch GmbH", "Rolex",
    "Samsung", "SAP", "Shell plc", "Siemens", "Sony", "Spotify", "Starbucks", "Tchibo", "Tesla, Inc.",
    "The Coca-Cola Company", "The Walt Disney Company", "TikTok", "Toyota", "Uber (Unternehmen)", "Visa Inc.",
    "Volkswagen", "Volvo Car Corporation", "Xiaomi", "YouTube", "Zalando"
  ],
  // Stars: Schauspieler, Sportler, Promis, Unternehmer (86)
  stars: [
    "Albert Einstein", "Angela Merkel", "Angelina Jolie", "Arnold Schwarzenegger", "Audrey Hepburn", "Barack Obama",
    "Bill Gates", "Boris Becker", "Brad Pitt", "Bruce Lee", "Chris Hemsworth", "Christoph Waltz", "Cillian Murphy",
    "Cristiano Ronaldo", "Daniel Radcliffe", "Denzel Washington", "Diane Kruger", "Dirk Nowitzki", "Donald Trump",
    "Dwayne Johnson", "Elon Musk", "Elyas M’Barek", "Emma Watson", "Florence Pugh", "Franz Beckenbauer", "Gronkh",
    "Heidi Klum", "Hugh Jackman", "Jackie Chan", "Jamal Musiala", "Jeff Bezos", "Jenna Ortega", "Jennifer Aniston",
    "Jennifer Lawrence", "Johnny Depp", "Joko Winterscheidt", "Julia Roberts", "Keanu Reeves", "Kim Kardashian",
    "Klaas Heufer-Umlauf", "Kylian Mbappé", "LeBron James", "Leonardo DiCaprio", "Lewis Hamilton", "Lionel Messi",
    "Manuel Neuer", "Margot Robbie", "Marilyn Monroe", "Mark Zuckerberg", "Matthias Schweighöfer", "Max Verstappen",
    "Meryl Streep", "Michael Jordan", "Michael Schumacher", "MontanaBlack", "Morgan Freeman", "MrBeast",
    "Muhammad Ali", "Natalie Portman", "Neymar", "Nicole Kidman", "Oprah Winfrey", "Pedro Pascal", "PewDiePie",
    "Robert Downey Jr.", "Roger Federer", "Ryan Gosling", "Ryan Reynolds", "Samuel L. Jackson", "Scarlett Johansson",
    "Sebastian Vettel", "Serena Williams", "Stefan Raab", "Steffi Graf", "Steve Jobs", "Sydney Sweeney",
    "Thomas Gottschalk", "Thomas Müller", "Til Schweiger", "Timothée Chalamet", "Tom Cruise", "Tom Hanks",
    "Toni Kroos", "Usain Bolt", "Will Smith", "Zendaya"
  ],
  // Allgemein: gut verlinkte Alltags- und Wissensartikel (116)
  general: [
    "Alpen", "Amazonas", "Apollo 11", "Atom", "Australien", "Automobil", "Bananen", "Berlin", "Bienen", "Bier",
    "Bitcoin", "Brasilien", "Brot", "Buddhismus", "Bundesliga", "Burg", "Charles Darwin", "China",
    "Christoph Kolumbus", "Computer", "Desoxyribonukleinsäure", "Dinosaurier", "Donald Duck", "Eiffelturm", "Eisbär",
    "Eisenbahn", "Elefanten", "Elektrizität", "Erde", "Erster Weltkrieg", "Europäische Union", "Fahrrad", "Fernsehen",
    "Feuer", "Flugzeug", "Formel 1", "Frankreich", "Fußball", "Gaius Iulius Caesar", "Gitarre", "Gold", "Haie",
    "Hamburg", "Harry Potter", "Haushund", "Hauskatze", "Hip-Hop", "Honig", "Indien", "Internet", "Islam", "Italien",
    "Japan", "Jesus Christus", "Johann Wolfgang von Goethe", "Kaffee", "Kakao", "Kartoffel", "Kernenergie",
    "Klimawandel", "Kreuzfahrtschiff", "Kulturapfel", "Käse", "Köln", "Leonardo da Vinci", "Licht", "London",
    "Mars (Planet)", "Martin Luther", "Mathematik", "Mittelalter", "Mona Lisa", "Mond", "Mount Everest", "Musik",
    "München", "Napoleon Bonaparte", "New York City", "Nil", "Olympische Spiele", "Ozean", "Papst", "Paris", "Pinguin",
    "Pizza", "Pyramide (Bauwerk)", "Raumfahrt", "Regenwald", "Reis", "Rhein", "Rom", "Russland", "Römisches Reich",
    "Sahara", "Schach", "Schokolade", "Schweiz", "Sonne", "Sonnensystem", "Spanien", "Tee", "Titanic (Schiff)",
    "Tomate", "Universum", "Vereinigte Staaten", "Vulkan", "Wale", "Wasser", "Wein", "Wikipedia", "Wolf", "Zitrone",
    "Zucker", "Zweiter Weltkrieg", "Ägypten", "Österreich"
  ],
};
