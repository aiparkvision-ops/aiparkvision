/*
  ============================================================
   PARK-VISION  -  Smart Parking  (Arduino Uno)   FINAL CODE
  ============================================================

  Ye code kya karta hai:
   1. Slot 7, 8, 9, 10 par 4 IR sensor hain -> asli (LIVE) reading.
   2. Baaki 16 slot ki FIXED (preset) reading niche PRESET_TAKEN me likhi hai.
   3. Barrier par 2 IR sensor + 1 servo:
        - ENTRY sensor (bahar wali side)  : car aaye -> barrier khulta hai (agar jagah hai)
        - EXIT  sensor (andar wali side)  : car jaye -> barrier khulta hai
        - Car nikal jaye + 2 second ke baad barrier band ho jata hai.
   4. 16x2 LCD par "Slots Left", "Booked" aur "Gate" dikhta hai.
   5. Har aadhe second me laptop ko ek line bhejta hai (USB se), jaise:
        {"slots":[1,0,1,...20 numbers...],"live":[7,8,9,10],"gate":0,"dir":0,"in":3,"out":1}
      (1 = car hai, 0 = khali)
   6. Laptop se "B2" jaisa message aata hai = 2 booking active hain -> LCD par dikhta hai.

  Wiring (pin list):
    Slot 7  IR OUT -> D2        Entry IR OUT (bahar) -> D6
    Slot 8  IR OUT -> D3        Exit  IR OUT (andar) -> D7
    Slot 9  IR OUT -> D4        Servo signal (orange) -> D9
    Slot 10 IR OUT -> D5        LCD SDA -> A4 , LCD SCL -> A5
    Sab IR sensor, servo, LCD:  VCC -> 5V ,  GND -> GND

  Zaroori library (Arduino IDE -> Library Manager se install karo):
    "LiquidCrystal I2C"  by Frank de Brabander
  (Servo library Arduino IDE ke saath pehle se aati hai.)
*/

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <Servo.h>

// ============================================================
//  SETTINGS - jarurat ho to yahin badlo
// ============================================================

const uint8_t TOTAL_SLOTS = 20;

// LCD ka I2C address. Zyada tar 0x27 hota hai. Na chale to 0x3F try karo
// (ya "1_lcd_test" wala scanner chalao, wo sahi address bata dega).
const uint8_t LCD_ADDRESS = 0x27;

// Kin slots par ASLI IR sensor laga hai, aur wo kis pin se juda hai.
// Dono list ka order same rakhna: slot 7 -> pin 2, slot 8 -> pin 3, ...
const uint8_t LIVE_SLOT[] = {7, 8, 9, 10};
const uint8_t LIVE_PIN[]  = {2, 3, 4, 5};
const uint8_t LIVE_COUNT  = sizeof(LIVE_SLOT) / sizeof(LIVE_SLOT[0]);

// Baaki slots ki FIXED reading:  true = car khadi hai (red),  false = khali (green)
// Slot 7-10 yahan ignore hote hain (unki reading sensor se aati hai).
// Presentation me jitni cars "pehle se khadi" dikhani ho utne slot true kar do.
const bool PRESET_TAKEN[TOTAL_SLOTS] = {
  true,  false, true,  false, false, true,                  // slot 1 - 6
  false, false, false, false,                               // slot 7 - 10  (LIVE)
  false, true,                                              // slot 11, 12
  false, false, true,  false, true,  false, false, false    // slot 13 - 20
};

// Barrier ke 2 sensor aur servo
const uint8_t ENTRY_IR_PIN = 6;     // bahar wali side (car andar aane ke liye)
const uint8_t EXIT_IR_PIN  = 7;     // andar wali side (car bahar jane ke liye)
const uint8_t SERVO_PIN    = 9;

// Servo ke angle. Barrier galat taraf khule to in dono ko aapas me badal do.
const int GATE_CLOSED_ANGLE = 0;
const int GATE_OPEN_ANGLE   = 90;
const unsigned long SERVO_STEP_MS = 15;   // chhota = barrier tez khulega
const int SERVO_STEP_DEG = 2;

// Zyada tar IR sensor (FC-51) car dikhne par LOW dete hain.
// Agar aapke sensor ulta kaam kare (khali me "car hai" bataye) to false kar do.
const bool SENSOR_ACTIVE_LOW = true;

const unsigned long SLOT_DEBOUNCE_MS = 400;    // reading itne der same rahe tabhi maani jaye
const unsigned long GATE_DEBOUNCE_MS = 60;
const unsigned long CLOSE_DELAY_MS   = 2000;   // car nikalne ke itne der baad barrier band
const unsigned long SEND_EVERY_MS    = 500;    // laptop ko data kitni der me bheje
const unsigned long BOOKED_TIMEOUT_MS = 10000; // laptop se 10 sec baat na aaye to Booked = 0

// ============================================================
//  Yahan se neeche kuch badalne ki zarurat nahi
// ============================================================

struct Sensor {
  uint8_t pin;
  bool raw;
  bool stable;
  unsigned long changedAt;
};

LiquidCrystal_I2C lcd(LCD_ADDRESS, 16, 2);
Servo gateServo;

Sensor liveSensor[LIVE_COUNT];
Sensor entryIr;
Sensor exitIr;

bool slotTaken[TOTAL_SLOTS];            // index 0 = slot 1

int gateAngle = GATE_CLOSED_ANGLE;
bool gateWantOpen = false;
unsigned long lastServoStep = 0;
uint8_t passDir = 0;                    // 0 = koi nahi, 1 = andar aa rahi, 2 = bahar ja rahi
bool sawEntry = false;
bool sawExit = false;
unsigned long lastBlockedAt = 0;
unsigned int carsIn = 0;
unsigned int carsOut = 0;
unsigned long fullMsgUntil = 0;

int bookedCount = 0;
unsigned long lastBookedMsg = 0;
char rxBuf[12];
uint8_t rxLen = 0;

unsigned long lastSend = 0;
char shown1[17] = "";
char shown2[17] = "";

// ---------- IR sensor padhna ----------
bool readHit(uint8_t pin) {
  bool level = digitalRead(pin);
  return SENSOR_ACTIVE_LOW ? (level == LOW) : (level == HIGH);
}

void initSensor(Sensor *s, uint8_t pin) {
  s->pin = pin;
  pinMode(pin, INPUT);
  s->raw = readHit(pin);
  s->stable = s->raw;
  s->changedAt = millis();
}

void updateSensor(Sensor *s, unsigned long now, unsigned long holdMs) {
  bool r = readHit(s->pin);
  if (r != s->raw) {
    s->raw = r;
    s->changedAt = now;
  }
  if (s->raw != s->stable && (now - s->changedAt) >= holdMs) {
    s->stable = s->raw;
  }
}

// ---------- slots ----------
void refreshSlots() {
  for (uint8_t i = 0; i < TOTAL_SLOTS; i++) slotTaken[i] = PRESET_TAKEN[i];
  for (uint8_t k = 0; k < LIVE_COUNT; k++) {
    slotTaken[LIVE_SLOT[k] - 1] = liveSensor[k].stable;
  }
}

int physicalFree() {
  int taken = 0;
  for (uint8_t i = 0; i < TOTAL_SLOTS; i++) if (slotTaken[i]) taken++;
  return TOTAL_SLOTS - taken;
}

// ---------- barrier ----------
void startPass(uint8_t dir, unsigned long now) {
  passDir = dir;
  gateWantOpen = true;
  sawEntry = entryIr.stable;
  sawExit = exitIr.stable;
  lastBlockedAt = now;
}

void finishPass() {
  // Car ne dono sensor cross kiye hon tabhi count karo
  if (passDir == 1 && sawEntry && sawExit) carsIn++;
  if (passDir == 2 && sawEntry && sawExit) carsOut++;
  gateWantOpen = false;
  passDir = 0;
}

void updateGate(unsigned long now) {
  bool entryHit = entryIr.stable;
  bool exitHit = exitIr.stable;

  if (!gateWantOpen) {
    if (exitHit) {
      startPass(2, now);                       // andar se car bahar jane wali hai
    } else if (entryHit) {
      if (physicalFree() > 0) {
        startPass(1, now);                     // jagah hai -> barrier kholo
      } else {
        fullMsgUntil = now + 3000;             // jagah nahi -> LCD par FULL dikhao
      }
    }
  } else {
    if (entryHit) sawEntry = true;
    if (exitHit) sawExit = true;
    if (entryHit || exitHit) lastBlockedAt = now;
    if (now - lastBlockedAt >= CLOSE_DELAY_MS) finishPass();
  }

  // servo ko dheere dheere ghumao (smooth barrier)
  int target = gateWantOpen ? GATE_OPEN_ANGLE : GATE_CLOSED_ANGLE;
  if (gateAngle != target && (now - lastServoStep) >= SERVO_STEP_MS) {
    lastServoStep = now;
    int diff = target - gateAngle;
    if (abs(diff) <= SERVO_STEP_DEG) gateAngle = target;
    else gateAngle += (diff > 0) ? SERVO_STEP_DEG : -SERVO_STEP_DEG;
    gateServo.write(gateAngle);
  }
}

// ---------- LCD ----------
void padLine(char *s) {
  uint8_t n = strlen(s);
  for (uint8_t i = n; i < 16; i++) s[i] = ' ';
  s[16] = 0;
}

void updateLcd(unsigned long now) {
  char l1[17];
  char l2[17];
  int phys = physicalFree();
  int walkIn = phys - bookedCount;
  if (walkIn < 0) walkIn = 0;

  if (phys == 0 || now < fullMsgUntil) {
    snprintf(l1, 17, "PARKING FULL!");
    snprintf(l2, 17, "Please wait...");
  } else {
    if (walkIn == 0) snprintf(l1, 17, "Only booked left");
    else snprintf(l1, 17, "Slots Left:%2d/%2d", walkIn, TOTAL_SLOTS);
    int b = bookedCount > 99 ? 99 : bookedCount;
    snprintf(l2, 17, "Book:%2d  Gate:%s", b, gateWantOpen ? "OP" : "CL");
  }
  padLine(l1);
  padLine(l2);

  if (strcmp(l1, shown1) != 0) {      // sirf badalne par likho (flicker nahi hoga)
    lcd.setCursor(0, 0);
    lcd.print(l1);
    strcpy(shown1, l1);
  }
  if (strcmp(l2, shown2) != 0) {
    lcd.setCursor(0, 1);
    lcd.print(l2);
    strcpy(shown2, l2);
  }
}

// ---------- laptop se baat ----------
void readLaptop(unsigned long now) {
  while (Serial.available() > 0) {
    char c = Serial.read();
    if (c == '\n') {
      rxBuf[rxLen] = 0;
      if (rxBuf[0] == 'B') {
        bookedCount = atoi(rxBuf + 1);
        lastBookedMsg = now;
      }
      rxLen = 0;
    } else if (c != '\r' && rxLen < sizeof(rxBuf) - 1) {
      rxBuf[rxLen++] = c;
    }
  }
  if (bookedCount != 0 && (now - lastBookedMsg) > BOOKED_TIMEOUT_MS) bookedCount = 0;
}

void sendToLaptop() {
  Serial.print(F("{\"slots\":["));
  for (uint8_t i = 0; i < TOTAL_SLOTS; i++) {
    Serial.print(slotTaken[i] ? 1 : 0);
    if (i < TOTAL_SLOTS - 1) Serial.print(',');
  }
  Serial.print(F("],\"live\":["));
  for (uint8_t k = 0; k < LIVE_COUNT; k++) {
    Serial.print(LIVE_SLOT[k]);
    if (k < LIVE_COUNT - 1) Serial.print(',');
  }
  Serial.print(F("],\"gate\":"));
  Serial.print(gateWantOpen ? 1 : 0);
  Serial.print(F(",\"dir\":"));
  Serial.print(passDir);
  Serial.print(F(",\"in\":"));
  Serial.print(carsIn);
  Serial.print(F(",\"out\":"));
  Serial.print(carsOut);
  Serial.println('}');
}

// ============================================================
void setup() {
  Serial.begin(9600);                 // laptop wale server me bhi 9600 hi hai

  gateServo.attach(SERVO_PIN);
  gateServo.write(GATE_CLOSED_ANGLE);

  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("  Park-Vision   ");
  lcd.setCursor(0, 1);
  lcd.print("  Starting...   ");

  for (uint8_t k = 0; k < LIVE_COUNT; k++) initSensor(&liveSensor[k], LIVE_PIN[k]);
  initSensor(&entryIr, ENTRY_IR_PIN);
  initSensor(&exitIr, EXIT_IR_PIN);

  delay(1500);
  lcd.clear();
  refreshSlots();
}

void loop() {
  unsigned long now = millis();

  for (uint8_t k = 0; k < LIVE_COUNT; k++) updateSensor(&liveSensor[k], now, SLOT_DEBOUNCE_MS);
  updateSensor(&entryIr, now, GATE_DEBOUNCE_MS);
  updateSensor(&exitIr, now, GATE_DEBOUNCE_MS);

  refreshSlots();
  readLaptop(now);
  updateGate(now);
  updateLcd(now);

  if (now - lastSend >= SEND_EVERY_MS) {
    lastSend = now;
    sendToLaptop();
  }
}
