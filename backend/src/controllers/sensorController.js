import Sensor from "../models/sensorReadingModel.js";
import Motor from "../models/motorModel.js";
import Alert from "../models/alertModel.js";


// export const sensorReadingController = async (req, res) => {
//   try {
//     // Extracting data from request body
//     const {
//       motorId,
//       deviceId,
//       temperature,
//       rpm,
//       vibration,
//       timestamp,
//       executedCommand
//     } = req.body;

//     const motor = await Motor.findOne({ motorId });

//     if (!motor) {
//       return res.status(404).json({
//         message: "Motor with Id does not exist"
//       });
//     }

//     // Verify device ID
//     if (motor.deviceId !== deviceId) {
//       return res.status(400).json({
//         message: "mismatch in device id"
//       });
//     }

//     const tempWarning = motor.temperatureThreshold.warning;
//     const tempCritical = motor.temperatureThreshold.critical;
//     const vibWarning = motor.vibrationThreshold.warning;
//     const vibCritical = motor.vibrationThreshold.critical;
//     const rpmMin = motor.rpmThreshold.min;
//     const rpmMax = motor.rpmThreshold.max;

//     // Check whether motor is running
//     const motorRunning = motor.powerState === "ON" || rpm > 0;

//     // Calculate motor health status
//     if (
//       temperature >= tempCritical ||
//       vibration >= vibCritical ||
//       (motorRunning && rpm <= rpmMin)
//     ) {
//       motor.status = "Critical";
//     }
//     else if (
//       temperature < tempWarning &&
//       vibration < vibWarning &&
//       (
//         !motorRunning ||
//         (rpm > rpmMin && rpm < rpmMax)
//       )
//     ) {
//       motor.status = "Healthy";
//     }
//     else {
//       motor.status = "Warning";
//     }

//     const newSensorReading = new Sensor({
//       motorId,
//       deviceId,
//       temperature,
//       rpm,
//       vibration,
//       timestamp
//     });

//     // Update actual motor state based on RPM
//     if (rpm > 0) {
//       motor.powerState = "ON";
//     }
//     else if (rpm === 0) {
//       motor.powerState = "OFF";
//     }

//     // --------------------------------
//     // COMMAND ACKNOWLEDGEMENT
//     // --------------------------------

//     let commandAcknowledged = false;

//     // Check whether ESP32 confirms the pending command
//     if (executedCommand === motor.pendingCommand) {

//       // Confirm TURN_OFF only when RPM is zero
//       if (executedCommand === "TURN_OFF" && rpm === 0) {
//         motor.pendingCommand = "NONE";
//         commandAcknowledged = true;
//       }

//       // Confirm TURN_ON only when RPM is greater than zero
//       else if (executedCommand === "TURN_ON" && rpm > 0) {
//         motor.pendingCommand = "NONE";
//         commandAcknowledged = true;
//       }
//     }

//     // --------------------------------
//     // COMMAND HANDLING
//     // --------------------------------

//     // Automatic shutdown has priority
//     if (motor.status === "Critical" && motor.autoShutdownEnabled) {

//       // Override a pending ON command or stop a running motor
//       if (
//         rpm > 0 ||
//         motor.powerState === "ON" ||
//         motor.pendingCommand === "TURN_ON"
//       ) {
//         motor.pendingCommand = "TURN_OFF";
//       }
//     }

//     // Send the pending command to ESP32
//     const command = motor.pendingCommand;

//     await motor.save();

//     const io = req.app.get("io");

//     // Alert logic
//     if (motor.status !== "Healthy") {
//       let message = [];

//       if (temperature >= tempCritical) {
//         message.push(
//           `Motor temperature is ${temperature}°C, which has exceeded the critical threshold of ${tempCritical}°C`
//         );
//       }
//       else if (temperature >= tempWarning) {
//         message.push(
//           `Motor temperature is ${temperature}°C, which has exceeded the warning threshold of ${tempWarning}°C`
//         );
//       }

//       if (vibration >= vibCritical) {
//         message.push(
//           `Motor vibration is ${vibration}, which has exceeded the critical threshold of ${vibCritical}`
//         );
//       }
//       else if (vibration >= vibWarning) {
//         message.push(
//           `Motor vibration is ${vibration}, which has exceeded the warning threshold of ${vibWarning}`
//         );
//       }

//       if (motorRunning && rpm < rpmMin) {
//         message.push(
//           `Motor RPM is ${rpm}, which is below the minimum allowed RPM of ${rpmMin}`
//         );
//       }

//       if (motorRunning && rpm > rpmMax) {
//         message.push(
//           `Motor RPM is ${rpm}, which has exceeded the maximum allowed RPM of ${rpmMax}`
//         );
//       }

//       const newAlert = new Alert({
//         motorId,
//         deviceId,
//         severity: motor.status,
//         message
//       });

//       await newAlert.save();

//       // Send new alert to connected clients
//       io.emit("newAlert", newAlert);
//     }

//     await newSensorReading.save();

//     // Send sensor update
//     io.emit("sensorUpdate", {
//       motorId: newSensorReading.motorId,
//       deviceId: newSensorReading.deviceId,
//       temperature: newSensorReading.temperature,
//       rpm: newSensorReading.rpm,
//       vibration: newSensorReading.vibration,
//       timestamp: newSensorReading.timestamp,
//       status: motor.status
//     });

//     // Send command to ESP32 in HTTP response
//     return res.status(201).json({
//       message: "Sensor reading added successfully",
//       newSensorReading,
//       command,
//       commandAcknowledged
//     });

//   } catch (err) {
//     console.log(err);

//     return res.status(500).json({
//       message: "Internal server error"
//     });
//   }
// };


const STARTUP_GRACE_PERIOD = 10000; // 10 seconds

export const sensorReadingController = async (req, res) => {
  try {
    // Extracting data from request body
    const {
      motorId,
      deviceId,
      temperature,
      rpm,
      vibration,
      timestamp
    } = req.body;

    const motor = await Motor.findOne({ motorId });

    if (!motor) {
      return res.status(404).json({
        message: "Motor with Id does not exist"
      });
    }

    // Verify device ID
    if (motor.deviceId !== deviceId) {
      return res.status(400).json({
        message: "mismatch in device id"
      });
    }

    const tempWarning = motor.temperatureThreshold.warning;
    const tempCritical = motor.temperatureThreshold.critical;
    const vibWarning = motor.vibrationThreshold.warning;
    const vibCritical = motor.vibrationThreshold.critical;
    const rpmMin = motor.rpmThreshold.min;
    const rpmMax = motor.rpmThreshold.max;

    // --------------------------------
    // MOTOR STATE AND COMMAND TRACKING
    // --------------------------------

    // Store previous motor state before updating it
    const motorWasRunning = motor.powerState === "ON";

    const turnOnPending = motor.pendingCommand === "TURN_ON";
    const turnOffPending = motor.pendingCommand === "TURN_OFF";

    // Check startup grace period
    let startupInProgress = false;

    if (turnOnPending) {

      // Handle older pending commands without a timestamp
      if (!motor.pendingCommandAt) {
        motor.pendingCommandAt = new Date();
      }

      const commandTime = new Date(motor.pendingCommandAt).getTime();
      const elapsedTime = Date.now() - commandTime;

      startupInProgress = elapsedTime < STARTUP_GRACE_PERIOD;
    }

    // --------------------------------
    // COMMAND ACKNOWLEDGEMENT
    // --------------------------------

    let commandAcknowledged = false;

    // Confirm TURN_ON when actual RPM becomes positive
    if (turnOnPending && rpm > 0) {
      motor.pendingCommand = "NONE";
      motor.pendingCommandAt = null;
      commandAcknowledged = true;
    }

    // Confirm TURN_OFF when RPM becomes zero
    else if (turnOffPending && rpm === 0) {
      motor.pendingCommand = "NONE";
      motor.pendingCommandAt = null;
      commandAcknowledged = true;
    }

    // --------------------------------
    // MOTOR HEALTH CALCULATION
    // --------------------------------

    // Motor is expected to run unless a TURN_OFF command is pending
    const motorExpectedToRun =
      !turnOffPending &&
      (motorWasRunning || turnOnPending || rpm > 0);

    // Ignore zero RPM during the startup grace period
    const rpmCritical =
      motorExpectedToRun &&
      !startupInProgress &&
      rpm <= rpmMin;

    // Calculate motor health status
    if (
      temperature >= tempCritical ||
      vibration >= vibCritical ||
      rpmCritical
    ) {
      motor.status = "Critical";
    }
    else if (
      temperature >= tempWarning ||
      vibration >= vibWarning ||
      (rpm > rpmMax && motorExpectedToRun)
    ) {
      motor.status = "Warning";
    }
    else {
      motor.status = "Healthy";
    }

    const newSensorReading = new Sensor({
      motorId,
      deviceId,
      temperature,
      rpm,
      vibration,
      timestamp
    });

    // --------------------------------
    // UPDATE ACTUAL MOTOR STATE
    // --------------------------------

    if (rpm > 0) {
      motor.powerState = "ON";
    }
    else if (rpm === 0) {
      motor.powerState = "OFF";
    }

    // --------------------------------
    // COMMAND HANDLING
    // --------------------------------

    // Handle failed motor startup after grace period
    if (
      turnOnPending &&
      !startupInProgress &&
      rpm === 0 &&
      motor.pendingCommand === "TURN_ON"
    ) {
      if (motor.autoShutdownEnabled) {

        // Startup failed: send shutdown command
        motor.pendingCommand = "TURN_OFF";
        motor.pendingCommandAt = new Date();

      }
      else {

        // Stop retrying the failed ON command
        motor.pendingCommand = "NONE";
        motor.pendingCommandAt = null;
      }
    }

    // Automatic shutdown has priority
    if (motor.status === "Critical" && motor.autoShutdownEnabled) {

      // Override a pending ON command or stop a running motor
      if (
        rpm > 0 ||
        motorWasRunning ||
        motor.pendingCommand === "TURN_ON"
      ) {

        if (motor.pendingCommand !== "TURN_OFF") {
          motor.pendingCommand = "TURN_OFF";
          motor.pendingCommandAt = new Date();
        }
      }
    }

    // Send the pending command to ESP32
    const command = motor.pendingCommand;

    await motor.save();

    const io = req.app.get("io");

    // --------------------------------
    // ALERT LOGIC
    // --------------------------------

    if (motor.status !== "Healthy") {
      let message = [];

      if (temperature >= tempCritical) {
        message.push(
          `Motor temperature is ${temperature}°C, which has exceeded the critical threshold of ${tempCritical}°C`
        );
      }
      else if (temperature >= tempWarning) {
        message.push(
          `Motor temperature is ${temperature}°C, which has exceeded the warning threshold of ${tempWarning}°C`
        );
      }

      if (vibration >= vibCritical) {
        message.push(
          `Motor vibration is ${vibration}, which has exceeded the critical threshold of ${vibCritical}`
        );
      }
      else if (vibration >= vibWarning) {
        message.push(
          `Motor vibration is ${vibration}, which has exceeded the warning threshold of ${vibWarning}`
        );
      }

      if (rpmCritical) {
        message.push(
          `Motor RPM is ${rpm}, which is below the minimum allowed RPM of ${rpmMin}`
        );
      }

      if (motorExpectedToRun && rpm > rpmMax) {
        message.push(
          `Motor RPM is ${rpm}, which has exceeded the maximum allowed RPM of ${rpmMax}`
        );
      }

      const newAlert = new Alert({
        motorId,
        deviceId,
        severity: motor.status,
        message
      });

      await newAlert.save();

      // Send new alert to connected clients
      io.emit("newAlert", newAlert);
    }

    await newSensorReading.save();

    // --------------------------------
    // SOCKET.IO SENSOR UPDATE
    // --------------------------------

    io.emit("sensorUpdate", {
      motorId: newSensorReading.motorId,
      deviceId: newSensorReading.deviceId,
      temperature: newSensorReading.temperature,
      rpm: newSensorReading.rpm,
      vibration: newSensorReading.vibration,
      timestamp: newSensorReading.timestamp,
      status: motor.status,
      powerState: motor.powerState,
      pendingCommand: motor.pendingCommand
    });

    // --------------------------------
    // SEND COMMAND TO ESP32
    // --------------------------------

    return res.status(201).json({
      message: "Sensor reading added successfully",
      newSensorReading,
      command,
      commandAcknowledged
    });

  } catch (err) {
    console.log(err);

    return res.status(500).json({
      message: "Internal server error"
    });
  }
};

// // getting latest redaing of a motor
// export const getLatestReadingController= async (req,res)=>{
//     try{
//         const {motorId}=req.params;
//         const latestReading = await Sensor.findOne({ motorId }).sort({ timestamp: -1 });
//         if (!latestReading) {
//             return res.status(404).json({
//                 message: "No sensor readings found for this motor"
//             });
//         }
//         return res.status(200).json({
//             message: "Latest sensor reading fetched successfully",
//             latestReading
//         });
    
//     } catch(err){
//         return res.status(500).json(
//             {
//               message:"Internal server error"
//             }
//         );
//     }
// };

// getting all reading of motor
export const getAllReadingController= async (req,res)=>{
    try{
        const {motorId}=req.params;
        const allReading = await Sensor.find({ motorId }).sort({ timestamp: 1 }); // sorting oldest-->new
        if (allReading.length===0) {
            return res.status(404).json({
                message: "No sensor readings found for this motor"
            });
        }
        return res.status(200).json({
            message: "all sensor readings for this motor fetched successfully",
            allReading
        });
    
    } catch(err){
         console.error("Get readings error:", err);
        return res.status(500).json(
            {
              message:"Internal server error"
            }
        );
    }
}