/*
  TEST 3 - Servo (barrier) test
  -----------------------------
  Servo ke 3 taar:
     Brown / Black  -> GND
     Red            -> 5V
     Orange / Yellow -> D9   (signal)

  Ye sketch barrier ko dheere dheere KHOLTA (0 -> 90) aur BAND karta (90 -> 0) hai,
  baar baar. Servo ke horn (plastic patti) par barrier wali patti laga do.

  Agar servo atak-atak ke chale ya Arduino restart ho jaye:
    - USB cable achhi rakho, ya servo ko alag 4 AA battery se chalao (GND common rakho).
*/

#include <Servo.h>

Servo gate;
const uint8_t SERVO_PIN = 9;

void setup() {
  Serial.begin(9600);
  gate.attach(SERVO_PIN);
  gate.write(0);
  delay(1000);
  Serial.println(F("Servo test shuru"));
}

void loop() {
  Serial.println(F("Barrier khul raha hai..."));
  for (int a = 0; a <= 90; a += 2) { gate.write(a); delay(15); }
  delay(2000);
  Serial.println(F("Barrier band ho raha hai..."));
  for (int a = 90; a >= 0; a -= 2) { gate.write(a); delay(15); }
  delay(2000);
}
