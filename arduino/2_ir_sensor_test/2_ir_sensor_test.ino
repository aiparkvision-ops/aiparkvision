/*
  TEST 2 - Saare 6 IR sensor ek saath test karo
  ---------------------------------------------
  Wiring (har sensor me 3 pin hoti hain: VCC, GND, OUT):
    Slot 7  sensor OUT -> D2       Barrier ENTRY (bahar) sensor OUT -> D6
    Slot 8  sensor OUT -> D3       Barrier EXIT  (andar) sensor OUT -> D7
    Slot 9  sensor OUT -> D4
    Slot 10 sensor OUT -> D5
    Sabke VCC -> 5V  aur  GND -> GND

  Upload karke Tools -> Serial Monitor kholo (9600 baud).
  Har sensor ke aage haath ya chhoti car lao:
     "CAR"  likha aana chahiye jab kuch saamne ho
     "--"   likha aana chahiye jab saamne kuch na ho
  Sensor ke upar chhota neela screw hota hai: use ghumake distance set karo
  (sensor ki red LED tab jale jab car/haath 2-5 cm door ho).

  Agar ULTA aaye (khali me CAR) to niche SENSOR_ACTIVE_LOW = false kar do
  aur wahi badlav final code me bhi karna.
*/

const bool SENSOR_ACTIVE_LOW = true;

const uint8_t PINS[6] = {2, 3, 4, 5, 6, 7};
const char* NAMES[6] = {"Slot7", "Slot8", "Slot9", "Slot10", "Entry", "Exit"};

void setup() {
  Serial.begin(9600);
  for (uint8_t i = 0; i < 6; i++) pinMode(PINS[i], INPUT);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println(F("IR sensor test shuru. Sensor ke saamne haath lao..."));
}

void loop() {
  bool any = false;
  for (uint8_t i = 0; i < 6; i++) {
    bool level = digitalRead(PINS[i]);
    bool hit = SENSOR_ACTIVE_LOW ? (level == LOW) : (level == HIGH);
    if (hit) any = true;
    Serial.print(NAMES[i]);
    Serial.print(F(": "));
    Serial.print(hit ? "CAR " : "-- ");
    Serial.print(F("   "));
  }
  Serial.println();
  digitalWrite(LED_BUILTIN, any ? HIGH : LOW);   // Arduino ki chhoti LED bhi jalegi
  delay(300);
}
