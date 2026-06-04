const noble = require('@abandonware/noble');
const fs = require('fs');

const SERVICE_UUID = '00112233445566778899aabbccddeeff';
const ACCEL_UUID = 'f29091654ce58da24c108b38c19f65cc';

// ===============================
// Sliding-window packet tracking
// - Marks skipped sequence numbers as lost when a newer seq is observed
// - If a previously skipped seq arrives later (within the window),
//   it recovers that loss (i.e., it's no longer considered lost)
// - Tracks duplicates and out-of-order arrivals
// ===============================

const WINDOW_SIZE = 64;

let highestSeq = null;
const lostPackets = new Set();

const logFile = `packet-loss-${Date.now()}.csv`;
fs.writeFileSync(logFile, 'timestamp,received,expected,lost,lossPercentage,duplicates,outOfOrder\n');
console.log(`Logging packet loss data to ${logFile}\n`);

noble.on('stateChange', async (state) => {
    if (state === 'poweredOn') {
        console.log('Bluetooth is on. Scanning for device "TEST"...');
        await noble.startScanningAsync([], false);
    } else {
        console.log('Bluetooth is off.');
        await noble.stopScanningAsync();
    }
});

noble.on('discover', async (peripheral) => {
    if (peripheral.advertisement.localName !== 'TEST') {
        return;
    }

    console.log(`Found device: ${peripheral.advertisement.localName} (${peripheral.address})`);

    await noble.stopScanningAsync();

    peripheral.once('connect', () => {
        console.log('Connected.\n');
    });

    peripheral.once('disconnect', () => {
        console.log('\nDisconnected.');

        if (measurementInterval) {
            clearInterval(measurementInterval);
        }

        process.exit(0);
    });

    await peripheral.connectAsync();

    const { characteristics } = await peripheral.discoverSomeServicesAndCharacteristicsAsync(
        [SERVICE_UUID],
        [ACCEL_UUID],
    );

    const accelChar = characteristics.find((c) => c.uuid === ACCEL_UUID);

    if (!accelChar) {
        console.error('Characteristic not found.');
        await peripheral.disconnectAsync();
        return;
    }

    console.log('Subscribed to packet stream.\n');

    let lastPacketTime = Date.now();

    // Process received sequence number using a sliding window bitmap.
    // Behavior:
    // - When a newer seq arrives, any skipped seqs are marked as lost.
    // - If a previously skipped seq arrives later (within WINDOW_SIZE),
    //   it clears the lost flag for that seq and is counted as received.
    function processPacket(packetCnt) {
        if (highestSeq == null) {
            highestSeq = packetCnt;
        } else {
            if (lostPackets.has(packetCnt)) {
                lostPackets.delete(packetCnt);
            }

            if (packetCnt > highestSeq) {
                // mark all packets from packetCnt to highestSeq, noninclusive, as missing
                for (let i = highestSeq + 1; i < packetCnt; i++) lostPackets.add(i);
                highestSeq = packetCnt;
            }
        }
    }

    accelChar.on('data', (data) => {
        // Packet count packed big-endian (upper 16 bits then lower 16 bits)
        const low = data.readUInt16BE(0);
        const high = data.readUInt16BE(2);

        const packetCount = ((high << 16) | low) >>> 0;

        processPacket(packetCount);

        const now = Date.now();
        const dt = now - lastPacketTime;
        lastPacketTime = now;

        console.log(
            `Seq=${packetCount} | dt=${dt}ms | highest=${highestSeq} | missing={${[...lostPackets].join(', ')}}`,
        );

        fs.appendFileSync(
            logFile,
            `Seq=${packetCount} | dt=${dt}ms | highest=${highestSeq} | missing={${[...lostPackets].join(', ')}}\n`,
        );
    });

    await accelChar.subscribeAsync();

    measurementInterval = setInterval(() => {
        const timestamp = new Date().toISOString();

        // const lossPercentage = intervalExpected > 0 ? ((intervalLost / intervalExpected) * 100).toFixed(3) : '0.000';
        // const totalLossPercentage = totalExpected > 0 ? ((totalLost / totalExpected) * 100).toFixed(3) : '0.000';

        // console.log(
        //     `[1s] Rx=${intervalReceived} | Expected=${intervalExpected} | Lost=${intervalLost} (${lossPercentage}%) | OoO=${outOfOrder} | Dup=${duplicates}`,
        // );

        // console.log(
        //     `[TOTAL] Rx=${totalUniqueReceived} | Expected=${totalExpected} | Lost=${totalLost} (${totalLossPercentage}%)`,
        // );

        // fs.appendFileSync(
        //     logFile,
        //     `${timestamp},${intervalReceived},${intervalExpected},${intervalLost},${lossPercentage},${duplicates},${outOfOrder}\n`,
        // );

        // Reset interval counters
        intervalReceived = 0;
        intervalExpected = 0;
        intervalLost = 0;
        duplicates = 0;
        outOfOrder = 0;
    }, 1000);
});
