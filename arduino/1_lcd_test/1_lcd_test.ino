/*
  TEST 1 - LCD (16x2 I2C) test
  ----------------------------
  Ye sketch KHUD dhoondh leta hai ki aapki LCD ka I2C address kya hai
  (0x27 ya 0x3F ya kuch aur) aur phir LCD par "Hello" likhta hai.

  Wiring:  LCD GND -> GND | LCD VCC -> 5V | LCD SDA -> A4 | LCD SCL -> A5

  Library chahiye: "LiquidCrystal I2C" by Frank de Brabander
  (Arduino IDE -> Sketch -> Include Library -> Manage Libraries -> search karke Install)

  Upload ke baad: Tools -> Serial Monitor kholo (niche baud rate 9600 chune).
  Wahan likha aayega:  "LCD address mila: 0x27"   <- ye address yaad rakho!
  Agar LCD par kuch nahi dikh raha, LCD ke peeche NEELA screw (potentiometer)
  dheere dheere ghumao jab tak letters dikhne na lagein.
*/

#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C *lcd;
byte foundAddress = 0;
unsigned int counter = 0;

void setup() {
  Serial.begin(9600);
  Wire.begin();
  Serial.println(F("I2C devices dhoondh raha hoon..."));

  for (byte a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      Serial.print(F("Device mila, address: 0x"));
      if (a < 16) Serial.print('0');
      Serial.println(a, HEX);
      if (foundAddress == 0) foundAddress = a;
    }
  }

  if (foundAddress == 0) {
    Serial.println(F("KOI DEVICE NAHI MILA! Wiring check karo: SDA->A4, SCL->A5, VCC->5V, GND->GND"));
    while (true) { }          // yahin ruk jao
  }

  Serial.print(F("LCD address mila: 0x"));
  Serial.println(foundAddress, HEX);

  lcd = new LiquidCrystal_I2C(foundAddress, 16, 2);
  lcd->init();
  lcd->backlight();
  lcd->setCursor(0, 0);
  lcd->print("Hello Park-Vision");
  lcd->setCursor(0, 1);
  lcd->print("LCD is working!");
  delay(2500);
  lcd->clear();
}

void loop() {
  lcd->setCursor(0, 0);
  lcd->print("Address: 0x");
  lcd->print(foundAddress, HEX);
  lcd->setCursor(0, 1);
  lcd->print("Seconds: ");
  lcd->print(counter);
  lcd->print("   ");
  counter++;
  delay(1000);
}
